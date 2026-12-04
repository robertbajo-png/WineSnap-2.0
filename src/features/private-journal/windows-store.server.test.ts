import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { journalDays } from "./domain";
import { createWindowsJournalErasure } from "./windows-erasure.server";
import { openWindowsJournalStore, type WindowsJournalStore } from "./windows-store.server";

const hour = 3_600_000;
const base = Date.parse("2026-12-03T11:00:00Z");
const fixtures: { close(): void }[] = [];

function fixture() {
  const parent = resolve("dist");
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(join(realpathSync.native(parent), "dev11-native-store-"));
  const owner = randomUUID();
  const peer = randomUUID();
  const installation = randomUUID();
  const key = randomBytes(32);
  let time = base;
  let noticeVersion = 1;
  let store: WindowsJournalStore;
  let checkScope = () => {};
  const open = (initialize = false) =>
    openWindowsJournalStore({
      directory: root,
      initialize,
      owner,
      installation,
      key,
      noticeVersion,
      now: () => time,
      verifyPath(path, directory) {
        assert.equal(directory ? path : dirname(path), root);
        assert.equal(lstatSync(path).isDirectory(), directory);
      },
      verifyStoreScope(directory) {
        assert.equal(directory, root);
        checkScope();
      },
    });
  const instance = {
    root,
    owner,
    peer,
    installation,
    get store() {
      return store;
    },
    advance(ms: number) {
      time += ms;
    },
    setScopeCheck(check: () => void) {
      checkScope = check;
    },
    reopen(version = noticeVersion) {
      store.close();
      noticeVersion = version;
      store = open();
    },
    checkpoint() {
      store.close();
      try {
        assert.deepEqual(readdirSync(root), ["journal-native.sqlite"]);
        return readFileSync(join(root, "journal-native.sqlite"));
      } finally {
        store = open();
      }
    },
    reopenCheckpoint(bytes: Buffer) {
      store.close();
      try {
        assert.deepEqual(readdirSync(root), ["journal-native.sqlite"]);
        writeFileSync(join(root, "journal-native.sqlite"), bytes);
      } finally {
        store = open();
      }
    },
    contentEnvelope() {
      const db = new DatabaseSync(join(root, "journal-native.sqlite"), { readOnly: true });
      try {
        const row = db.prepare("SELECT envelope FROM journal WHERE slot = 'content'").get();
        assert.ok(row?.envelope instanceof Uint8Array);
        return row.envelope;
      } finally {
        db.close();
      }
    },
    replaceContent(envelope?: Uint8Array) {
      store.close();
      const db = new DatabaseSync(join(root, "journal-native.sqlite"));
      try {
        if (envelope)
          db.prepare("UPDATE journal SET envelope = ? WHERE slot = 'content'").run(envelope);
        else db.exec("DELETE FROM journal WHERE slot = 'content'");
      } finally {
        db.close();
      }
      store = open();
    },
    close() {
      store?.close();
      key.fill(0);
      assert.equal(dirname(realpathSync.native(root)), realpathSync.native(parent));
      for (const file of readdirSync(root)) {
        assert.match(file, /^journal-native\.sqlite(?:-wal|-shm|-journal)?$/);
        const path = join(root, file);
        assert.ok(lstatSync(path).isFile());
        unlinkSync(path);
      }
      rmdirSync(root);
    },
  };
  fixtures.push(instance);
  store = open(true);
  return instance;
}

afterEach(() => {
  for (const item of fixtures.splice(0)) item.close();
});

function health(store: WindowsJournalStore) {
  const lease = store.beginMaintenance();
  assert.ok(lease);
  assert.notEqual(store.pruneMaintenance(lease), undefined);
  assert.equal(store.passMaintenance(lease), true);
}

function holdAuthority(store: WindowsJournalStore, owner: string) {
  assert.equal(store.setHold(true), true);
  const anchor = store.prepareArchiveRestore(owner);
  assert.ok(anchor);
  return anchor.authority;
}

function success(store: WindowsJournalStore, owner: string, command: object = { action: "read" }) {
  const result = store.command(owner, command);
  if (result.status !== 200) assert.fail("Synthetic journal command did not succeed");
  return result;
}

function allow(store: WindowsJournalStore, owner: string, feature: "goal" | "readings") {
  const current = success(store, owner).state;
  const revision =
    feature === "goal" ? current.goalChoice.revision : current.readingsChoice.revision;
  return success(store, owner, { action: "enable", feature, revision, notice: 1 }).state;
}

function add(store: WindowsJournalStore, owner: string, reading: { at: string; value: string }) {
  const revision = success(store, owner).state.readingsChoice.revision;
  const data = { ...reading, method: "blood", unit: "mmol/L" };
  const result = success(store, owner, { action: "addReading", revision, reading: data }).state;
  return result.readings.find((item) => item.reading.value === reading.value)!;
}

describe.skipIf(process.platform !== "win32")("native Windows journal store", () => {
  it("invalidates a prepared reply and requires proven continuity after a scope loss", async () => {
    const f = fixture();
    f.store.setHold(false);
    health(f.store);
    allow(f.store, f.owner, "readings");
    const reading = add(f.store, f.owner, {
      at: new Date(base - 1000).toISOString().replace(".000", ""),
      value: "48.019",
    });
    const authority = holdAuthority(f.store, f.owner);
    expect(f.store.setHold(false)).toBe(true);
    health(f.store);
    const prepared = success(f.store, f.owner);
    expect(prepared.state.readings).toEqual([reading]);
    f.setScopeCheck(() => {
      throw new Error("Synthetic scope loss");
    });
    expect(f.store.confirm(f.owner, prepared.stamp, prepared.expiresAt)).toBe(false);
    f.setScopeCheck(() => {});
    expect(() => f.store.command(f.owner, { action: "read" })).toThrow("store scope unavailable");
    expect(() => f.store.beginMaintenance()).toThrow("store scope unavailable");
    expect(() => f.store.holdErasure(f.owner)).toThrow("store scope unavailable");
    f.reopen();
    expect(success(f.store, f.owner).state.readings).toEqual([]);
    expect(f.store.confirm(f.owner, prepared.stamp, prepared.expiresAt)).toBe(false);
    expect(f.store.setHold(false)).toBe(false);
    expect(await f.store.releaseColdHold(f.owner, (digest) => digest === authority)).toBe(true);
    health(f.store);
    expect(success(f.store, f.owner).state.readings).toEqual([reading]);
  });

  it("rolls back a private update if scope is lost after the write but before commit", async () => {
    const f = fixture();
    f.store.setHold(false);
    health(f.store);
    const before = allow(f.store, f.owner, "goal");
    const authority = holdAuthority(f.store, f.owner);
    expect(f.store.setHold(false)).toBe(true);
    health(f.store);
    let checks = 0;
    f.setScopeCheck(() => {
      if (++checks === 2) throw new Error("Synthetic late scope loss");
    });
    expect(() =>
      f.store.command(f.owner, {
        action: "setGoal",
        revision: before.goalChoice.revision,
        goal: { period: "meal", grams: "81.673" },
      }),
    ).toThrow("store scope unavailable");
    expect(checks).toBe(2);
    f.setScopeCheck(() => {});
    f.reopen();
    expect(await f.store.releaseColdHold(f.owner, (digest) => digest === authority)).toBe(true);
    health(f.store);
    const after = success(f.store, f.owner).state;
    expect(after.goalChoice.revision).toBe(before.goalChoice.revision);
    expect(after.goal).toBeNull();
  });

  it("refuses an unexpected rollback sidecar in an already opened WAL store", () => {
    const f = fixture();
    const path = join(f.root, "journal-native.sqlite-journal");
    writeFileSync(path, "synthetic sidecar", { flag: "wx" });
    expect(() => f.store.command(f.owner, { action: "read" })).toThrow("store scope unavailable");
    unlinkSync(path);
    expect(() => f.store.command(f.owner, { action: "read" })).toThrow("store scope unavailable");
  });

  it("starts held, keeps choices separate and reopens without automatic access", async () => {
    const f = fixture();
    const initial = success(f.store, f.owner);
    expect(initial.maintenancePaused).toBe(true);
    expect(initial.state.goalChoice.enabled || initial.state.readingsChoice.enabled).toBe(false);
    expect(f.store.command(f.peer, { action: "read" }).status).toBe(403);
    expect(
      f.store.command(f.owner, {
        action: "enable",
        feature: "goal",
        notice: 1,
        revision: initial.state.goalChoice.revision,
      }).status,
    ).toBe(403);
    health(f.store);
    expect(success(f.store, f.owner).maintenancePaused).toBe(true);
    f.store.setHold(false);
    expect(success(f.store, f.owner).maintenancePaused).toBe(true);
    health(f.store);
    const goal = allow(f.store, f.owner, "goal");
    expect(goal.readingsChoice.enabled).toBe(false);
    success(f.store, f.owner, {
      action: "setGoal",
      revision: goal.goalChoice.revision,
      goal: { period: "meal", grams: "4231.987" },
    });
    const readings = allow(f.store, f.owner, "readings");
    expect(
      f.store.command(f.owner, {
        action: "addReading",
        revision: readings.readingsChoice.revision,
        reading: {
          method: "blood",
          unit: "ppm",
          at: "2026-12-03T11:31:41+01:00",
          value: "654321.777",
        },
      }).status,
    ).toBe(400);
    const entry = add(f.store, f.owner, { at: "2026-12-03T11:31:41+01:00", value: "654321.777" });
    expect(entry.reading.at).toBe("2026-12-03T11:31:41+01:00");
    for (const file of ["journal-native.sqlite", "journal-native.sqlite-wal"]) {
      const bytes = readFileSync(join(f.root, file));
      expect(
        bytes.includes("654321.777") || bytes.includes("4231.987") || bytes.includes(f.owner),
      ).toBe(false);
    }
    const old = success(f.store, f.owner);
    const authority = holdAuthority(f.store, f.owner);
    f.reopen();
    const held = success(f.store, f.owner);
    expect(held.state.goal).toBeNull();
    expect(held.state.readings).toEqual([]);
    expect(f.store.confirm(f.owner, old.stamp, old.expiresAt)).toBe(false);
    expect(await f.store.releaseColdHold(f.owner, (digest) => digest === authority)).toBe(true);
    expect(success(f.store, f.owner).maintenancePaused).toBe(true);
    success(f.store, f.owner, {
      action: "disable",
      feature: "readings",
      revision: held.state.readingsChoice.revision,
    });
    health(f.store);
    const current = success(f.store, f.owner).state;
    expect(current.goal?.grams).toBe("4231.987");
    expect(current.readings).toEqual([]);
  });

  it("refuses to release a replayed checkpoint, despite successful maintenance", async () => {
    const f = fixture();
    f.store.setHold(false);
    health(f.store);
    allow(f.store, f.owner, "readings");
    const entry = add(f.store, f.owner, { at: "2026-12-03T10:42:00Z", value: "111.927" });
    const original = success(f.store, f.owner);
    const lease = f.store.beginMaintenance()!;
    expect(f.store.pruneMaintenance(lease)).toBe(0);
    const oldArchive = f.store.capture(f.owner, lease);
    assert.ok(oldArchive);
    expect(oldArchive.state.readings).toEqual([entry]);
    expect(f.store.passMaintenance(lease)).toBe(true);

    const checkpoint = f.checkpoint();
    let withdrawnAuthority: string | undefined;
    try {
      const withdrawn = success(f.store, f.owner, {
        action: "disable",
        feature: "readings",
        revision: original.state.readingsChoice.revision,
      }).state;
      expect(withdrawn.readingsChoice.enabled).toBe(false);
      const current = f.store.prepareArchiveRestore(f.owner);
      assert.ok(current);
      withdrawnAuthority = current.authority;
      f.advance(hour);
      f.reopenCheckpoint(checkpoint);
    } finally {
      checkpoint.fill(0);
    }

    const reopened = success(f.store, f.owner);
    expect(reopened.maintenancePaused).toBe(true);
    expect(reopened.state.readingsChoice.enabled).toBe(true);
    expect(reopened.state.readings).toEqual([]);
    expect(f.store.confirm(f.owner, original.stamp, original.expiresAt)).toBe(false);
    expect(
      f.store.command(f.owner, {
        action: "export",
        goalRevision: reopened.state.goalChoice.revision,
        readingsRevision: reopened.state.readingsChoice.revision,
      }).status,
    ).toBe(403);
    assert.ok(withdrawnAuthority);
    expect(f.store.prepareArchiveRestore(f.owner)?.authority).not.toBe(withdrawnAuthority);
    expect(f.store.restore(f.owner, oldArchive, undefined)).toBeUndefined();
    expect(f.store.setHold(false)).toBe(false);
    expect(await f.store.releaseColdHold(f.owner, (digest) => digest === withdrawnAuthority)).toBe(
      false,
    );
    const heldLease = f.store.beginMaintenance()!;
    expect(f.store.capture(f.owner, heldLease)).toBeUndefined();
    expect(f.store.pruneMaintenance(heldLease)).toBe(0);
    expect(f.store.capture(f.owner, heldLease)).toBeNull();
    expect(f.store.passMaintenance(heldLease)).toBe(true);
    expect(success(f.store, f.owner).maintenancePaused).toBe(true);
    expect(success(f.store, f.owner).state.readings).toEqual([]);
    expect(
      f.store.command(f.owner, {
        action: "export",
        goalRevision: reopened.state.goalChoice.revision,
        readingsRevision: reopened.state.readingsChoice.revision,
      }).status,
    ).toBe(403);
  });

  it("binds verified cold release to the owner and the exact held revision", async () => {
    const f = fixture();
    expect(f.store.setHold(false)).toBe(true);
    health(f.store);
    allow(f.store, f.owner, "readings");
    const reading = add(f.store, f.owner, { at: "2026-12-03T10:42:00Z", value: "1.015" });
    const authority = holdAuthority(f.store, f.owner);
    f.reopen();
    health(f.store);
    let checks = 0;
    const verify = (digest: string) => {
      checks++;
      return digest === authority;
    };
    expect(await f.store.releaseColdHold(f.peer, verify)).toBe(false);
    expect(checks).toBe(0);
    expect(
      await f.store.releaseColdHold(f.owner, () => {
        throw new Error("Synthetic proof unavailable");
      }),
    ).toBe(false);
    expect(
      await f.store.releaseColdHold(f.owner, (digest) => {
        expect(f.store.setHold(true)).toBe(true);
        return verify(digest);
      }),
    ).toBe(false);
    expect(checks).toBe(1);
    expect(f.store.prepareArchiveRestore(f.owner)?.authority).toBe(authority);
    expect(success(f.store, f.owner).state.readings).toEqual([]);
    expect(await f.store.releaseColdHold(f.owner, verify)).toBe(true);
    expect(success(f.store, f.owner).maintenancePaused).toBe(true);
    expect(success(f.store, f.owner).state.readings).toEqual([]);
    health(f.store);
    expect(success(f.store, f.owner).state.readings).toEqual([reading]);
  });

  it("never serves or archives a replayed goal with a newer verified control", async () => {
    const f = fixture();
    expect(f.store.setHold(false)).toBe(true);
    health(f.store);
    const first = allow(f.store, f.owner, "goal");
    const saved = success(f.store, f.owner, {
      action: "setGoal",
      revision: first.goalChoice.revision,
      goal: { period: "meal", grams: "111.021" },
    }).state;
    const old = f.contentEnvelope();
    try {
      success(f.store, f.owner, {
        action: "disable",
        feature: "goal",
        revision: saved.goalChoice.revision,
      });
      const current = allow(f.store, f.owner, "goal");
      const revised = success(f.store, f.owner, {
        action: "setGoal",
        revision: current.goalChoice.revision,
        goal: { period: "meal", grams: "222.069" },
      }).state;
      const authority = holdAuthority(f.store, f.owner);
      f.replaceContent(old);
      expect(await f.store.releaseColdHold(f.owner, (digest) => digest === authority)).toBe(true);
      health(f.store);
      expect(success(f.store, f.owner).state.goal).toBeNull();
      const exported = success(f.store, f.owner, {
        action: "export",
        goalRevision: revised.goalChoice.revision,
        readingsRevision: revised.readingsChoice.revision,
      }).state;
      expect(exported.goal).toBeNull();
      const lease = f.store.beginMaintenance()!;
      expect(f.store.pruneMaintenance(lease)).toBe(0);
      expect(f.store.capture(f.owner, lease)?.state.goal).toBeNull();
    } finally {
      old.fill(0);
    }
  });

  it.each(["current", "withdrawn", "expired"] as const)(
    "publishes a prepared backup at most once and only while it is %s",
    (state) => {
      const { store, owner, peer, advance } = fixture();
      expect(store.setHold(false)).toBe(true);
      health(store);
      const enabled = allow(store, owner, "readings");
      add(store, owner, {
        at: new Date(base - journalDays * 24 * hour + 2_000).toISOString().replace(".000", ""),
        value: "1.008",
      });
      const attempt = store.beginMaintenance();
      assert.ok(attempt);
      expect(store.pruneMaintenance(attempt)).toBe(0);
      const snapshot = store.capture(owner, attempt);
      assert.ok(snapshot);
      expect(snapshot.state.readings).toHaveLength(1);
      const publish = vi.fn();
      expect(store.publishCapture(peer, attempt, snapshot, publish)).toBe(false);
      expect(store.publishCapture(owner, attempt, { ...snapshot }, publish)).toBe(false);
      if (state === "withdrawn") {
        success(store, owner, {
          action: "disable",
          feature: "readings",
          revision: enabled.readingsChoice.revision,
        });
      } else if (state === "expired") advance(2_000);
      expect(store.publishCapture(owner, attempt, snapshot, publish)).toBe(state === "current");
      expect(store.publishCapture(owner, attempt, snapshot, publish)).toBe(false);
      expect(publish).toHaveBeenCalledTimes(state === "current" ? 1 : 0);
    },
  );

  it("restores only missing data that has a current permit, not expired, edited or deleted records", async () => {
    const f = fixture();
    f.store.setHold(false);
    health(f.store);
    const goal = allow(f.store, f.owner, "goal");
    success(f.store, f.owner, {
      action: "setGoal",
      revision: goal.goalChoice.revision,
      goal: { period: "meal", grams: "33.1" },
    });
    allow(f.store, f.owner, "readings");
    const valid = add(f.store, f.owner, { at: "2026-12-03T10:42:00Z", value: "1.001" });
    const deleted = add(f.store, f.owner, { at: "2026-12-03T10:43:00Z", value: "1.002" });
    const edited = add(f.store, f.owner, { at: "2026-12-03T10:44:00Z", value: "1.003" });
    add(f.store, f.owner, {
      at: new Date(base - journalDays * 24 * hour + hour).toISOString().replace(".000", ""),
      value: "1.004",
    });
    const lease = f.store.beginMaintenance();
    assert.ok(lease);
    expect(f.store.passMaintenance(lease)).toBe(false);
    expect(f.store.capture(f.owner, lease)).toBeUndefined();
    expect(f.store.pruneMaintenance(lease)).toBe(0);
    const archive = f.store.capture(f.owner, lease);
    assert.ok(archive);
    assert.equal(f.store.passMaintenance(lease), true);
    const revision = success(f.store, f.owner).state.readingsChoice.revision;
    success(f.store, f.owner, {
      action: "deleteReading",
      revision,
      id: deleted.id,
      entryRevision: deleted.revision,
    });
    success(f.store, f.owner, {
      action: "editReading",
      revision,
      id: edited.id,
      entryRevision: edited.revision,
      reading: { ...edited.reading, value: "1.005" },
    });
    f.advance(2 * hour);
    health(f.store);
    f.store.setHold(true);
    const beforeLoss = f.store.prepareArchiveRestore(f.owner);
    assert.ok(beforeLoss);
    f.replaceContent();
    const reopened = f.store.prepareArchiveRestore(f.owner);
    assert.ok(reopened);
    expect(reopened.authority).toBe(beforeLoss.authority);
    expect(reopened.stamp).not.toBe(beforeLoss.stamp);
    expect(f.store.prepareArchiveRestore(f.peer)).toBeUndefined();
    expect(f.store.restore(f.owner, archive, undefined)).toBeUndefined();
    expect(f.store.restore(f.peer, archive, reopened)).toBeUndefined();
    expect(f.store.restore(f.owner, archive, beforeLoss)).toBeUndefined();
    expect(f.store.restore(f.owner, archive, { ...reopened })).toBeUndefined();
    expect(
      f.store.restore(f.owner, { ...archive, installation: randomUUID() }, reopened),
    ).toBeUndefined();
    expect(f.store.restore(f.owner, archive, reopened)).toBeUndefined();
    const restore = () => f.store.restore(f.owner, archive, f.store.prepareArchiveRestore(f.owner));
    expect(restore()).toEqual({ goals: 1, readings: 1 });
    expect(restore()).toEqual({ goals: 0, readings: 0 });
    expect(
      await f.store.releaseColdHold(f.owner, (digest) => digest === beforeLoss.authority),
    ).toBe(true);
    health(f.store);
    expect(success(f.store, f.owner).state.readings).toEqual([valid]);
    f.store.setHold(true);
    const paused = success(f.store, f.owner).state;
    success(f.store, f.owner, {
      action: "disable",
      feature: "readings",
      revision: paused.readingsChoice.revision,
    });
    expect(restore()).toEqual({ goals: 0, readings: 0 });
    f.advance(7 * 24 * hour);
    expect(restore()).toBeUndefined();
  });

  it("does not reinitialize missing content without a bound witness", async () => {
    const f = fixture();
    f.replaceContent();
    expect(await f.store.releaseColdHold(f.owner, () => true)).toBe(false);
    expect(f.store.prepareArchiveRestore(f.owner)).toBeDefined();
  });

  it("holds before queuing and requires a durable purge before acknowledging Auth deletion", async () => {
    const f = fixture();
    expect(f.store.setHold(false)).toBe(true);
    health(f.store);
    allow(f.store, f.owner, "readings");
    add(f.store, f.owner, { at: "2026-12-03T10:42:00Z", value: "1.006" });
    const before = success(f.store, f.owner);
    let uid: string | undefined;
    let queueAvailable = false;
    let ackAvailable = false;
    let acknowledgments = 0;
    const erase = () =>
      createWindowsJournalErasure({
        owner: f.owner,
        currentStore: () => f.store,
        async queue(actor, operation) {
          uid ??= operation;
          expect(operation).toEqual(uid);
          expect(f.store.confirm(actor, before.stamp, before.expiresAt)).toBe(false);
          expect(f.store.command(actor, { action: "read" }).status).toBe(403);
          if (!queueAvailable) throw new Error("Synthetic receipt outage");
          return true;
        },
        async acknowledgePurge(actor, operation) {
          expect(operation).toEqual(uid);
          expect(f.store.purgeErasure(actor, operation)).toBe(true);
          acknowledgments++;
          return ackAvailable;
        },
      });
    expect(await erase().retry()).toEqual({ queued: false, readyForAuthDeletion: false });
    expect(f.store.erasureState(f.owner)).toBeUndefined();
    expect(await erase().request(f.peer)).toEqual({ queued: false, readyForAuthDeletion: false });
    expect(await erase().request(f.owner)).toEqual({ queued: false, readyForAuthDeletion: false });
    expect(acknowledgments).toBe(0);
    f.reopen();
    queueAvailable = true;
    expect(await erase().retry()).toEqual({ queued: true, readyForAuthDeletion: false });
    f.reopen();
    ackAvailable = true;
    expect(await erase().retry()).toEqual({ queued: true, readyForAuthDeletion: true });
    expect(await erase().retry()).toEqual({ queued: true, readyForAuthDeletion: true });
    expect(acknowledgments).toBe(2);
    expect(f.store.purgeErasure(f.owner, randomUUID())).toBe(false);
    expect(f.store.holdErasure(f.peer)).toBeUndefined();
    expect(f.store.command(f.owner, { action: "read" }).status).toBe(403);
    expect(f.store.setHold(false)).toBe(false);
    expect(await f.store.releaseColdHold(f.owner, () => true)).toBe(false);
    expect(f.store.beginMaintenance()).toBeUndefined();
  });

  it("keeps earlier choices and archives blocked without preventing withdrawal or a separate fresh opt-in", async () => {
    const f = fixture();
    f.store.setHold(false);
    health(f.store);
    const goal = allow(f.store, f.owner, "goal");
    success(f.store, f.owner, {
      action: "setGoal",
      revision: goal.goalChoice.revision,
      goal: { period: "meal", grams: "133.007" },
    });
    allow(f.store, f.owner, "readings");
    add(f.store, f.owner, { at: "2026-12-03T10:42:00Z", value: "6.907" });
    const lease = f.store.beginMaintenance()!;
    expect(f.store.pruneMaintenance(lease)).toBe(0);
    const old = f.store.capture(f.owner, lease);
    assert.ok(old);
    expect(old.noticeVersion).toBe(1);
    const authority = holdAuthority(f.store, f.owner);

    f.reopen(2);
    expect(f.store.restore(f.owner, old, f.store.prepareArchiveRestore(f.owner))).toBeUndefined();
    expect(await f.store.releaseColdHold(f.owner, (digest) => digest === authority)).toBe(true);
    health(f.store);
    const { state: redacted } = success(f.store, f.owner);
    expect(redacted.goalChoice.needsReview && redacted.readingsChoice.needsReview).toBe(true);
    expect(redacted.goal).toBeNull();
    expect(redacted.readings).toEqual([]);
    expect(
      f.store.command(f.owner, {
        action: "export",
        goalRevision: redacted.goalChoice.revision,
        readingsRevision: redacted.readingsChoice.revision,
      }).status,
    ).toBe(409);
    expect(
      f.store.command(f.owner, {
        action: "setGoal",
        revision: redacted.goalChoice.revision,
        goal: { period: "meal", grams: "12.0" },
      }).status,
    ).toBe(409);
    const off = success(f.store, f.owner, {
      action: "disable",
      feature: "goal",
      revision: redacted.goalChoice.revision,
    }).state;
    const enable = { action: "enable", feature: "goal", revision: off.goalChoice.revision };
    expect(f.store.command(f.owner, { ...enable, notice: 1 }).status).toBe(400);
    const fresh = success(f.store, f.owner, { ...enable, notice: 2 }).state;
    const saved = success(f.store, f.owner, {
      action: "setGoal",
      revision: fresh.goalChoice.revision,
      goal: { period: "meal", grams: "15.125" },
    }).state;
    const exported = success(f.store, f.owner, {
      action: "export",
      goalRevision: saved.goalChoice.revision,
      readingsRevision: saved.readingsChoice.revision,
    }).state;
    expect(exported.goal?.grams).toBe("15.125");
    expect(exported.readingsChoice.needsReview).toBe(true);
    expect(exported.readings).toEqual([]);
    f.store.setHold(true);
    const withdrawn = success(f.store, f.owner, {
      action: "disable",
      feature: "readings",
      revision: saved.readingsChoice.revision,
    }).state;
    expect(withdrawn.readingsChoice.enabled).toBe(false);
    expect(withdrawn.goalChoice.enabled).toBe(true);
  });
});
