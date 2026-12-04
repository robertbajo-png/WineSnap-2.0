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

  it("recovers only still-permitted entries when the witnessed content slot is lost", async () => {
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
    state(store, {
      action: "deleteReading",
      revision,
      id: deleteEntry.id,
      entryRevision: deleteEntry.revision,
    });
    store.close();
    witness.close();
    const db = new DatabaseSync(join(f.storeDirectory, "journal-native.sqlite"));
    try {
      db.exec("DELETE FROM journal WHERE slot = 'content'");
    } finally {
      db.close();
    }

    const reopened = f.store(false, f.witness(false));
    const anchor = reopened.prepareArchiveRestore(owner);
    assert.ok(anchor);
    expect(reopened.restore(owner, archive, anchor)).toEqual({ goals: 0, readings: 1 });
    expect(await reopened.releaseColdHold(owner)).toBe(true);
    expect(state(reopened).readings).toEqual([]);
    expect(reopened.passMaintenance(prune(reopened))).toBe(true);
    expect(state(reopened).readings).toEqual([keepEntry]);
  });
});
