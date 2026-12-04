import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { openWindowsControlWitness } from "./windows-control-witness.server";
import { openWindowsJournalStore, type WindowsJournalStore } from "./windows-store.server";

const fixtures: (() => void)[] = [];

function fixture() {
  const out = resolve("dist");
  mkdirSync(out, { recursive: true });
  assert.equal(realpathSync.native(out), out);
  assert.ok(!/(?:^|[\\/])onedrive[^\\/]*(?:[\\/]|$)/i.test(out));
  const root = mkdtempSync(join(out, "dev11-witness-unit-"));
  const storeDirectory = join(root, "store");
  const witnessDirectory = join(root, "witness");
  const owner = randomUUID();
  const installation = randomUUID();
  const witnessKey = randomBytes(32);
  const storeKey = randomBytes(32);
  const close: (() => void)[] = [];
  let independent = true;
  mkdirSync(storeDirectory);
  mkdirSync(witnessDirectory);
  const verifyPath = (path: string, directory: boolean) => {
    assert.ok([storeDirectory, witnessDirectory].includes(directory ? path : dirname(path)));
    assert.equal(lstatSync(path).isDirectory(), directory);
  };
  const instance = {
    owner,
    witnessDirectory,
    storeDirectory,
    setIndependent(value: boolean) {
      independent = value;
    },
    witness(initialize: boolean, selectedOwner = owner) {
      const handle = openWindowsControlWitness({
        directory: witnessDirectory,
        installation,
        owner: selectedOwner,
        key: witnessKey,
        verifyPath,
        verifyWitnessScope: () => independent,
        initialize,
      });
      close.push(() => handle.close());
      return handle;
    },
    store(initialize: boolean, witness?: Parameters<typeof openWindowsJournalStore>[0]["witness"]) {
      const handle = openWindowsJournalStore({
        directory: storeDirectory,
        installation,
        owner,
        key: storeKey,
        verifyPath,
        verifyStoreScope: (path) => verifyPath(path, true),
        witness,
        initialize,
      });
      close.push(() => handle.close());
      return handle;
    },
  };
  fixtures.push(() => {
    for (const stop of close.reverse()) stop();
    witnessKey.fill(0);
    storeKey.fill(0);
    assert.equal(dirname(realpathSync.native(root)), out);
    for (const directory of [storeDirectory, witnessDirectory]) {
      assert.equal(realpathSync.native(directory), directory);
      for (const name of readdirSync(directory)) {
        assert.match(name, /^journal-(?:native|witness)\.sqlite(?:-wal|-shm|-journal)?$/);
        const path = join(directory, name);
        assert.ok(lstatSync(path).isFile());
        unlinkSync(path);
      }
      rmdirSync(directory);
    }
    rmdirSync(root);
  });
  return instance;
}

afterEach(() => {
  for (const dispose of fixtures.splice(0)) dispose();
});

function changeFixtureContent(directory: string, change: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(join(directory, "journal-native.sqlite"));
  try {
    change(db);
  } finally {
    db.close();
  }
}

describe.skipIf(process.platform !== "win32")("independent Windows journal witness", () => {
  it("persists only the expected next proof across close and refuses stale writers", () => {
    const f = fixture();
    const first = randomBytes(32).toString("hex");
    const next = randomBytes(32).toString("hex");
    const writer = f.witness(true);
    expect(writer.isUnenrolled()).toBe(true);
    writer.prepare(null, first);
    expect(writer.isCurrent(first)).toBe(false);
    expect(writer.confirmCommitted(next)).toBe(false);
    expect(writer.confirmCommitted(first)).toBe(true);
    const other = f.witness(false);
    writer.prepare(first, next);
    expect(() => other.prepare(first, randomBytes(32).toString("hex"))).toThrow(
      /no longer matches/,
    );
    writer.close();
    other.close();
    const reopened = f.witness(false);
    expect(reopened.confirmCommitted(first)).toBe(false);
    expect(reopened.isCurrent(next)).toBe(false);
    expect(reopened.confirmCommitted(next)).toBe(true);
    expect(reopened.isCurrent(next)).toBe(true);
    expect(() => reopened.prepare(null, first)).toThrow(/no longer matches/);
  });

  it("rejects a witness for another owner and a changed authenticated record", () => {
    const f = fixture();
    const witness = f.witness(true);
    const next = randomBytes(32).toString("hex");
    witness.prepare(null, next);
    witness.close();
    expect(() => f.witness(false, randomUUID())).toThrow(/authentication failed/);
    const db = new DatabaseSync(join(f.witnessDirectory, "journal-witness.sqlite"));
    try {
      db.exec("UPDATE witness SET phase = 'ready' WHERE slot = 1");
    } finally {
      db.close();
    }
    expect(() => f.witness(false)).toThrow(/authentication failed/);
  });

  it("does not allow overlapping paths, an omitted witness, or unverified scope", async () => {
    const f = fixture();
    const witness = f.witness(true);
    expect(() => f.store(true, { ...witness, directory: f.storeDirectory })).toThrow(
      /binding invalid/,
    );
    const active = f.store(true, witness);
    expect(active.setHold(false)).toBe(true);
    f.setIndependent(false);
    expect(() => active.command(f.owner, { action: "read" })).toThrow(/continuity unavailable/);
    f.setIndependent(true);
    expect(() => active.command(f.owner, { action: "read" })).toThrow(/continuity unavailable/);
    active.close();
    witness.close();
    expect(() => f.store(false)).toThrow(/binding invalid/);
    const recovered = f.store(false, f.witness(false));
    expect(await recovered.releaseColdHold(randomUUID())).toBe(false);
    expect(await recovered.releaseColdHold(f.owner)).toBe(true);
    expect(recovered.command(f.owner, { action: "read" })).toMatchObject({
      status: 200,
      maintenancePaused: true,
    });
  });

  it.each(["reading", "readings opt-out", "goal opt-out", "both opt-outs"] as const)(
    "respects a %s request made after journal content loss",
    async (withdraw) => {
      const f = fixture();
      const witness = f.witness(true);
      const store = f.store(true, witness);
      const owner = f.owner;
      const state = (on: WindowsJournalStore, input: object = { action: "read" }) => {
        const result = on.command(owner, input);
        assert.equal(result.status, 200);
        return result.state;
      };
      const prune = (on: WindowsJournalStore) => {
        const attempt = on.beginMaintenance();
        assert.ok(attempt);
        assert.equal(on.pruneMaintenance(attempt), 0);
        return attempt;
      };
      expect(store.setHold(false)).toBe(true);
      expect(store.passMaintenance(prune(store))).toBe(true);
      const goal = state(store, {
        action: "enable",
        feature: "goal",
        revision: state(store).goalChoice.revision,
        notice: 1,
      });
      const savedGoal = { period: "meal", grams: "30" };
      state(store, {
        action: "setGoal",
        revision: goal.goalChoice.revision,
        goal: savedGoal,
      });
      const enabled = state(store, {
        action: "enable",
        feature: "readings",
        revision: state(store).readingsChoice.revision,
        notice: 1,
      });
      const revision = enabled.readingsChoice.revision;
      for (const value of ["354.173", "354.174"]) {
        state(store, {
          action: "addReading",
          revision,
          reading: {
            method: "breath",
            unit: "ppm",
            value,
            at: new Date(Date.now() - 15000).toISOString().replace(/\.\d{3}Z$/, "Z"),
          },
        });
      }
      const attempt = prune(store);
      const archive = store.capture(owner, attempt);
      assert.ok(archive);
      expect(store.passMaintenance(attempt)).toBe(true);
      const [deleteEntry, keepEntry] = archive.state.readings;
      assert.ok(deleteEntry && keepEntry);
      store.close();
      witness.close();
      changeFixtureContent(f.storeDirectory, (db) => {
        db.exec("DELETE FROM journal WHERE slot = 'content'");
      });

      const reopened = f.store(false, f.witness(false));
      expect(await reopened.releaseColdHold(owner)).toBe(false);
      const held = reopened.command(owner, { action: "read" });
      expect(held).toMatchObject({
        status: 200,
        maintenancePaused: true,
        state: {
          goalChoice: { enabled: true },
          readingsChoice: { enabled: true, revision },
          goal: null,
          readings: [],
        },
      });
      assert.equal(held.status, 200);
      expect(reopened.confirm(owner, held.stamp, held.expiresAt)).toBe(true);
      expect(
        reopened.command(owner, {
          action: "export",
          goalRevision: held.state.goalChoice.revision,
          readingsRevision: revision,
        }).status,
      ).toBe(403);
      const beforeWithdrawal = reopened.prepareArchiveRestore(owner);
      assert.ok(beforeWithdrawal);
      expect(reopened.beginMaintenance()).toBeUndefined();
      expect(reopened.confirm(owner, held.stamp, held.expiresAt)).toBe(true);
      const startEmpty = withdraw === "both opt-outs";
      const disableReadings = { action: "disable", feature: "readings", revision };
      const request = {
        reading: {
          action: "deleteReading",
          revision,
          id: deleteEntry.id,
          entryRevision: deleteEntry.revision,
        },
        "readings opt-out": disableReadings,
        "goal opt-out": {
          action: "disable",
          feature: "goal",
          revision: held.state.goalChoice.revision,
        },
        "both opt-outs": disableReadings,
      }[withdraw];
      expect(reopened.command(randomUUID(), request).status).toBe(403);
      let updated = state(reopened, request);
      if (startEmpty) {
        expect(await reopened.releaseColdHold(owner)).toBe(false);
        updated = state(reopened, {
          action: "disable",
          feature: "goal",
          revision: updated.goalChoice.revision,
        });
        expect(await reopened.releaseColdHold(randomUUID())).toBe(false);
        expect(await reopened.releaseColdHold(owner, () => false)).toBe(false);
        expect(
          await reopened.releaseColdHold(owner, async () => {
            reopened.setHold(true);
            return true;
          }),
        ).toBe(false);
      }
      expect(updated.goalChoice.enabled).toBe(withdraw !== "goal opt-out" && !startEmpty);
      expect(updated.readingsChoice.enabled).toBe(withdraw !== "readings opt-out" && !startEmpty);
      expect(updated.readings).toEqual([]);
      expect(updated.goal).toBeNull();
      expect(reopened.confirm(owner, held.stamp, held.expiresAt)).toBe(false);
      expect(reopened.restore(owner, archive, beforeWithdrawal)).toBeUndefined();
      changeFixtureContent(f.storeDirectory, (db) => {
        expect(db.prepare("SELECT 1 FROM journal WHERE slot = 'content'").get()).toBeUndefined();
      });
      const anchor = reopened.prepareArchiveRestore(owner);
      assert.ok(anchor);
      expect(anchor.authority).not.toBe(beforeWithdrawal.authority);
      const keptReadings = {
        reading: [keepEntry],
        "readings opt-out": [],
        "goal opt-out": archive.state.readings,
        "both opt-outs": [],
      }[withdraw];
      const keptGoal = withdraw === "goal opt-out" || startEmpty ? null : savedGoal;
      if (!startEmpty) {
        expect(await reopened.releaseColdHold(owner)).toBe(false);
        expect(reopened.restore(owner, archive, anchor)).toEqual({
          goals: keptGoal ? 1 : 0,
          readings: keptReadings.length,
        });
      }
      expect(await reopened.releaseColdHold(owner)).toBe(true);
      expect(state(reopened).readings).toEqual([]);
      expect(reopened.passMaintenance(prune(reopened))).toBe(true);
      const ready = state(reopened);
      expect(ready.goal).toEqual(keptGoal);
      expect(ready.readings).toEqual(keptReadings);
      if (startEmpty) {
        expect(ready.goalChoice.enabled).toBe(false);
        expect(ready.readingsChoice.enabled).toBe(false);
        expect(ready.goalChoice.revision).not.toBe(updated.goalChoice.revision);
        expect(ready.readingsChoice.revision).not.toBe(updated.readingsChoice.revision);
      }
    },
  );

  it.each(["prune", "publish"] as const)(
    "retires a held tick if content disappears before %s",
    (where) => {
      const f = fixture();
      const store = f.store(true, f.witness(true));
      const started = store.beginMaintenance();
      assert.ok(started);
      if (where === "publish") expect(store.pruneMaintenance(started)).toBe(0);
      changeFixtureContent(f.storeDirectory, (db) => {
        db.exec("DELETE FROM journal WHERE slot = 'content'");
      });
      if (where === "prune") expect(store.pruneMaintenance(started)).toBeUndefined();
      expect(store.passMaintenance(started)).toBe(false);
      expect(store.prepareArchiveRestore(f.owner)).toBeDefined();
      expect(store.command(f.owner, { action: "read" })).toMatchObject({
        status: 200,
        maintenancePaused: true,
      });
    },
  );

  it("does not mistake an invalid content envelope for an absent slot", async () => {
    const f = fixture();
    const witness = f.witness(true);
    const store = f.store(true, witness);
    expect(store.setHold(false)).toBe(true);
    const attempt = store.beginMaintenance();
    assert.ok(attempt);
    expect(store.pruneMaintenance(attempt)).toBe(0);
    expect(store.passMaintenance(attempt)).toBe(true);
    const initial = store.command(f.owner, { action: "read" });
    assert.equal(initial.status, 200);
    const enabled = store.command(f.owner, {
      action: "enable",
      feature: "readings",
      revision: initial.state.readingsChoice.revision,
      notice: 1,
    });
    assert.equal(enabled.status, 200);
    expect(store.setHold(true)).toBe(true);
    const beforeLoss = store.prepareArchiveRestore(f.owner);
    assert.ok(beforeLoss);
    store.close();
    witness.close();
    changeFixtureContent(f.storeDirectory, (db) => {
      db.exec("UPDATE journal SET envelope = zeroblob(4) WHERE slot = 'content'");
    });
    const reopened = f.store(false, f.witness(false));
    expect(() => reopened.command(f.owner, { action: "read" })).toThrow(
      /invalid native journal envelope/i,
    );
    expect(() =>
      reopened.command(f.owner, {
        action: "disable",
        feature: "readings",
        revision: enabled.state.readingsChoice.revision,
      }),
    ).toThrow(/invalid native journal envelope/i);
    await expect(reopened.releaseColdHold(f.owner)).rejects.toThrow(
      /invalid native journal envelope/i,
    );
    expect(reopened.prepareArchiveRestore(f.owner)?.authority).toBe(beforeLoss.authority);
    changeFixtureContent(f.storeDirectory, (db) => {
      expect(
        db.prepare("SELECT length(envelope) AS bytes FROM journal WHERE slot = 'content'").get(),
      ).toMatchObject({ bytes: 4 });
    });
  });
});
