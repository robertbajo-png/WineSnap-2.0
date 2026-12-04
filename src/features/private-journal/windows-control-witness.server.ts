import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, lstatSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { uuid } from "./domain";
import {
  assertNativePath,
  nativeIdentity,
  requireNativeIdentity,
} from "./windows-store-path.server";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const record = z.discriminatedUnion("phase", [
  z.strictObject({ phase: z.literal("empty"), digest: z.null() }),
  z.strictObject({ phase: z.enum(["pending", "ready"]), digest }),
]);
type RecordState = z.infer<typeof record>;

// The caller must attest the witness's actual independent copy and recovery scope.
export function openWindowsControlWitness({
  directory,
  installation,
  owner,
  key,
  verifyPath,
  verifyWitnessScope,
  initialize = false,
}: {
  directory: string;
  installation: string;
  owner: string;
  key: Uint8Array;
  verifyPath: (path: string, directory: boolean) => void;
  verifyWitnessScope: (directory: string) => boolean;
  initialize?: boolean;
}) {
  if (
    process.platform !== "win32" ||
    key.length !== 32 ||
    typeof verifyWitnessScope !== "function" ||
    !/^[a-z]:\\/i.test(directory)
  )
    throw new Error("Native journal witness required");
  uuid.parse(installation);
  uuid.parse(owner);
  const root = resolve(directory);
  const file = join(root, "journal-witness.sqlite");
  const members = [file, `${file}-wal`, `${file}-shm`];
  const rollbackFile = `${file}-journal`;
  const rootIdentity = nativeIdentity(root, true);
  verifyPath(root, true);
  if (existsSync(file) === initialize) throw new Error("Unexpected native witness state");
  const prior = initialize ? undefined : nativeIdentity(file, false);
  for (const path of members) {
    assertNativePath(path);
    if (existsSync(path)) {
      if (initialize) throw new Error("Unexpected native witness sidecar");
      verifyPath(path, false);
    }
  }
  const checkMembers = (identities: ReturnType<typeof nativeIdentity>[]) => {
    requireNativeIdentity(rootIdentity);
    for (const identity of identities) requireNativeIdentity(identity);
    if (lstatSync(rollbackFile, { throwIfNoEntry: false }))
      throw new Error("Unexpected native witness sidecar");
  };
  const checkScope = (identities: ReturnType<typeof nativeIdentity>[]) => {
    checkMembers(identities);
    if (verifyWitnessScope(root) !== true) throw new Error("Native witness scope not verified");
    checkMembers(identities);
  };
  checkScope(prior ? [prior] : []);
  const db = new DatabaseSync(file);
  const secret = Buffer.from(key);
  let bound: ReturnType<typeof nativeIdentity>[] = [];
  let closed = false;
  let invalid = false;

  const check = () => {
    if (closed || invalid) throw new Error("Native journal witness unavailable");
    try {
      checkScope(bound);
    } catch (error) {
      invalid = true;
      secret.fill(0);
      throw error;
    }
  };
  const tag = ({ phase, digest }: RecordState) =>
    createHmac("sha256", secret)
      .update(
        JSON.stringify(["winesnap-native-journal-witness-v1", installation, owner, phase, digest]),
      )
      .digest();
  function read(): RecordState {
    const row = db.prepare("SELECT phase, digest, tag FROM witness WHERE slot = 1").get();
    const value = record.parse(row && { phase: row.phase, digest: row.digest });
    if (
      !(row?.tag instanceof Uint8Array) ||
      row.tag.length !== 32 ||
      !timingSafeEqual(row.tag, tag(value))
    )
      throw new Error("Native witness authentication failed");
    return value;
  }
  function write(value: RecordState) {
    db.prepare(
      "INSERT INTO witness (slot, phase, digest, tag) VALUES (1, ?, ?, ?) ON CONFLICT(slot) DO UPDATE SET phase=excluded.phase, digest=excluded.digest, tag=excluded.tag",
    ).run(value.phase, value.digest, tag(value));
  }
  function transaction<T>(change: () => T) {
    check();
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = change();
      check();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  }
  function checkedRead() {
    check();
    const state = read();
    check();
    return state;
  }

  try {
    if (db.prepare("PRAGMA journal_mode = WAL").get()?.journal_mode !== "wal")
      throw new Error("Native witness transaction log unavailable");
    db.exec("PRAGMA synchronous = FULL; PRAGMA temp_store = MEMORY; PRAGMA trusted_schema = OFF;");
    if (initialize)
      transaction(() => {
        db.exec(
          "CREATE TABLE witness (slot INTEGER PRIMARY KEY CHECK(slot = 1), phase TEXT NOT NULL, digest TEXT, tag BLOB NOT NULL) STRICT",
        );
        write({ phase: "empty", digest: null });
      });
    // Existing witness records are never replaced during startup.
    read();
    for (const path of members) verifyPath(path, false);
    if (prior) requireNativeIdentity(prior);
    bound = members.map((path) => nativeIdentity(path, false));
    check();
  } catch (error) {
    secret.fill(0);
    db.close();
    throw error;
  }

  return Object.freeze({
    directory: root,
    owner,
    installation,
    isUnenrolled() {
      return checkedRead().phase === "empty";
    },
    isCurrent(expected: string) {
      const state = checkedRead();
      return state.phase === "ready" && state.digest === expected;
    },
    prepare(previous: string | null, next: string) {
      digest.parse(next);
      transaction(() => {
        const state = read();
        if (
          previous === next ||
          (previous === null
            ? state.phase !== "empty"
            : state.phase !== "ready" || state.digest !== previous)
        )
          throw new Error("Native witness no longer matches journal control");
        // Once pending, the earlier fingerprint is no longer a release proof.
        write({ phase: "pending", digest: next });
      });
    },
    confirmCommitted(expected: string) {
      digest.parse(expected);
      return transaction(() => {
        const state = read();
        if (state.digest !== expected) return false;
        if (state.phase === "pending") write({ phase: "ready", digest: expected });
        return true;
      });
    },
    close() {
      if (closed) return;
      closed = true;
      secret.fill(0);
      db.close();
    },
  });
}

export type WindowsControlWitness = ReturnType<typeof openWindowsControlWitness>;
