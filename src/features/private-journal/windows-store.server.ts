import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, lstatSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  hasCurrentJournalChoice,
  journalCommandsForNotice,
  journalConsentVersion,
  journalDays,
  journalLimit,
  journalState,
  mealGoal,
  readingInWindow,
  uuid,
  type JournalState,
} from "./domain";
import type { WindowsControlWitness } from "./windows-control-witness.server";
import {
  assertNativePath,
  nativeIdentity,
  overlappingNativeDirectories,
  requireNativeIdentity,
} from "./windows-store-path.server";

const hour = 3_600_000;
const holdMs = 75 * 60_000;
const attemptMs = 5 * 60_000;
const retentionMs = journalDays * 24 * hour;
const expires = z.number().int().nonnegative();
const notice = z.number().int().positive();
const choice = z.strictObject({
  revision: uuid,
  since: expires.nullable(),
  notice: notice.nullable().default(null),
});
const controlSchema = z.strictObject({
  stamp: uuid,
  witnessRevision: uuid.nullable().default(null),
  goal: choice,
  readings: choice,
  goalSaved: z.boolean(),
  permits: z.array(z.strictObject({ id: uuid, revision: uuid, until: expires })).max(journalLimit),
  held: z.boolean(),
  checked: expires.nullable(),
  attempt: z.strictObject({ id: uuid, at: expires, pruned: z.boolean() }).nullable(),
  erasure: z
    .strictObject({ id: uuid, purged: z.boolean(), acknowledged: z.boolean().default(false) })
    .nullable(),
});
const contentSchema = z.strictObject({
  goal: mealGoal.nullable(),
  goalRevision: uuid.nullable().default(null),
  readings: journalState.shape.readings,
});
const archiveSchema = z.strictObject({
  version: z.literal(1),
  format: z.literal("owned-windows-native"),
  installation: uuid,
  owner: uuid,
  noticeVersion: notice,
  capturedAt: z.iso.datetime(),
  state: journalState,
});

type Control = z.infer<typeof controlSchema>;
type Content = z.infer<typeof contentSchema>;
type State = { control: Control; content: Content };
type Slot = "control" | "content";
type CapturedArchive = z.infer<typeof archiveSchema>;
type RestoreAnchor = Readonly<{ stamp: string; authority: string }>;
type CommandResult =
  | {
      status: 200;
      stamp: string;
      state: JournalState;
      expiresAt: string | null;
      maintenancePaused?: true;
    }
  | { status: 400 | 403 | 409 | 429 };

const empty = (): Content => ({ goal: null, goalRevision: null, readings: [] });
const newChoice = () => ({ revision: randomUUID(), since: null, notice: null });
const renew = (control: Control) => (control.stamp = randomUUID());

function expiry(control: Control, now: number) {
  return !control.held &&
    !control.attempt &&
    control.checked !== null &&
    control.checked <= now &&
    control.checked + holdMs > now
    ? control.checked + holdMs
    : null;
}

function currentAttempt(control: Control, id: string, now: number) {
  const attempt = control.attempt;
  return !control.erasure && attempt?.id === id && attempt.at <= now && attempt.at > now - attemptMs
    ? attempt
    : undefined;
}

const restoreHeld = (control: Control) => control.held && !control.erasure && !control.attempt;

function prune({ control, content }: State, now: number) {
  const live = control.permits.filter(({ until }) => until > now);
  const removed = control.permits.length - live.length;
  if (removed) {
    const ids = new Set(live.map(({ id }) => id));
    control.permits = live;
    content.readings = content.readings.filter(({ id }) => ids.has(id));
    renew(control);
  }
  return removed;
}

const currentChoice = (value: Control["goal"], version: number) =>
  value.since !== null && value.notice === version;

function summary({ control, content }: State, redact: boolean, version: number) {
  const revisions = new Map(control.permits.map(({ id, revision }) => [id, revision]));
  const choiceSummary = (value: Control["goal"]) => ({
    enabled: value.since !== null,
    revision: value.revision,
    ...(value.since !== null && !currentChoice(value, version) ? { needsReview: true } : {}),
  });
  return journalState.parse({
    goalChoice: choiceSummary(control.goal),
    readingsChoice: choiceSummary(control.readings),
    goal:
      !redact && currentChoice(control.goal, version) && control.goalSaved ? content.goal : null,
    readings:
      !redact && currentChoice(control.readings, version)
        ? content.readings
            .filter(({ id, revision }) => revisions.get(id) === revision)
            .sort(
              (a, b) =>
                Date.parse(b.reading.at) - Date.parse(a.reading.at) || a.id.localeCompare(b.id),
            )
        : [],
  });
}

export function openWindowsJournalStore({
  directory,
  installation,
  owner,
  key,
  verifyPath,
  verifyStoreScope,
  witness,
  initialize = false,
  now = Date.now,
  noticeVersion = journalConsentVersion,
}: {
  directory: string;
  installation: string;
  owner: string;
  key: Uint8Array;
  // The host adapter verifies startup paths and then the open store's ACL and copy scope.
  verifyPath: (path: string, directory: boolean) => void;
  verifyStoreScope: (directory: string) => void;
  witness?: Pick<
    WindowsControlWitness,
    | "directory"
    | "installation"
    | "owner"
    | "isUnenrolled"
    | "isCurrent"
    | "prepare"
    | "confirmCommitted"
  >;
  initialize?: boolean;
  now?: () => number;
  // The host uses the compiled notice; synthetic fixtures can exercise a version change.
  noticeVersion?: number;
}) {
  if (process.platform !== "win32" || key.length !== 32 || typeof verifyStoreScope !== "function")
    throw new Error("Native Windows journal required");
  uuid.parse(installation);
  uuid.parse(owner);
  notice.parse(noticeVersion);
  const commandSchema = z.union([
    journalCommandsForNotice(noticeVersion),
    z.strictObject({ action: z.literal("export"), goalRevision: uuid, readingsRevision: uuid }),
  ]);
  if (!/^[a-z]:\\/i.test(directory)) throw new Error("Absolute native journal directory required");
  const root = resolve(directory);
  if (
    witness &&
    (witness.owner !== owner ||
      witness.installation !== installation ||
      overlappingNativeDirectories(root, witness.directory))
  )
    throw new Error("Native journal witness binding invalid");
  if (initialize && witness && !witness.isUnenrolled())
    throw new Error("Native journal witness already bound");
  const filename = join(root, "journal-native.sqlite");
  const storeFiles = [filename, `${filename}-wal`, `${filename}-shm`];
  const rollbackFile = `${filename}-journal`;
  const rootIdentity = nativeIdentity(root, true);
  verifyPath(root, true);
  if (existsSync(filename) === initialize)
    throw new Error("Unexpected native journal initialization state");
  const priorDatabase = initialize ? undefined : nativeIdentity(filename, false);
  for (const name of [...storeFiles, rollbackFile]) {
    assertNativePath(name);
    if (existsSync(name)) {
      if (initialize) throw new Error("Native journal sidecar already exists");
      verifyPath(name, false);
    }
  }
  const assertStartupIdentity = () => {
    requireNativeIdentity(rootIdentity);
    if (priorDatabase) requireNativeIdentity(priorDatabase);
  };
  assertStartupIdentity();

  const db = new DatabaseSync(filename);
  const secret = Buffer.from(key);
  let closed = false;
  let scopeLost = false;
  let coldContinuityRequired = !initialize;
  let boundFiles: ReturnType<typeof nativeIdentity>[] = [];
  const restoreAnchors = new WeakSet<RestoreAnchor>();
  const captureAnchors = new WeakMap<
    CapturedArchive,
    { attempt: string; stamp: string; capturedAt: number; expiresAt: number }
  >();
  const clock = () => expires.parse(now());
  const aad = (slot: Slot) =>
    Buffer.from(`winesnap-native-journal:1:${installation}:${owner}:${slot}`);

  function controlAuthority(control: Control) {
    // The durable authority includes accepted notices, not the running app's notice version.
    // The latter still controls visibility and archive compatibility independently.
    return createHash("sha256")
      .update("winesnap-native-journal-control-authority-v2\n")
      .update(
        JSON.stringify([
          installation,
          owner,
          control.goal,
          control.goalSaved,
          control.readings,
          control.permits,
          control.erasure,
          ...(control.witnessRevision ? [control.witnessRevision] : []),
        ]),
      )
      .digest("hex");
  }

  function write(slot: Slot, value: unknown) {
    const iv = randomBytes(12);
    const plain = Buffer.from(JSON.stringify(value));
    try {
      if (plain.length > 256 * 1024) throw new Error("Native journal exceeds its limit");
      const cipher = createCipheriv("aes-256-gcm", secret, iv);
      cipher.setAAD(aad(slot));
      const body = Buffer.concat([cipher.update(plain), cipher.final()]);
      db.prepare(
        "INSERT INTO journal (slot, envelope) VALUES (?, ?) ON CONFLICT(slot) DO UPDATE SET envelope = excluded.envelope",
      ).run(slot, Buffer.concat([iv, cipher.getAuthTag(), body]));
    } finally {
      plain.fill(0);
    }
  }

  function read(slot: Slot) {
    const row = db.prepare("SELECT envelope FROM journal WHERE slot = ?").get(slot);
    if (!row) return undefined;
    if (
      !(row.envelope instanceof Uint8Array) ||
      row.envelope.length <= 28 ||
      row.envelope.length > 256 * 1024 + 28
    )
      throw new Error("Invalid native journal envelope");
    const body = row.envelope;
    const cipher = createDecipheriv("aes-256-gcm", secret, body.subarray(0, 12));
    cipher.setAAD(aad(slot));
    cipher.setAuthTag(body.subarray(12, 28));
    const chunk = cipher.update(body.subarray(28));
    let plain: Buffer | undefined;
    try {
      plain = Buffer.concat([chunk, cipher.final()]);
      return JSON.parse(plain.toString("utf8")) as unknown;
    } finally {
      chunk.fill(0);
      plain?.fill(0);
    }
  }

  function assertOpenScope() {
    if (closed || scopeLost) throw new Error("Native journal store scope unavailable");
    const requireBoundPaths = () => {
      requireNativeIdentity(rootIdentity);
      for (const file of boundFiles) requireNativeIdentity(file);
      if (lstatSync(rollbackFile, { throwIfNoEntry: false }))
        throw new Error("Unexpected native journal sidecar");
    };
    try {
      requireBoundPaths();
      verifyStoreScope(root);
      requireBoundPaths();
    } catch {
      // Do not let a transient recovery resume this handle or confirm an earlier reply.
      scopeLost = true;
      secret.fill(0);
      throw new Error("Native journal store scope unavailable");
    }
  }

  function transaction<T>(work: () => T, verify = assertOpenScope, creating = false): T {
    verify();
    db.exec("BEGIN IMMEDIATE");
    try {
      const previous = witness && !creating ? controlAuthority(readControl()) : null;
      const result = work();
      verify();
      let prepared: string | undefined;
      if (witness) {
        const next = readControl();
        if (controlAuthority(next) !== previous) {
          next.witnessRevision = randomUUID();
          prepared = controlAuthority(next);
          write("control", next);
          // Invalidate the previous proof durably before any SQLite commit.
          witness.prepare(previous, prepared);
          verify();
        }
      }
      db.exec("COMMIT");
      if (prepared && witness?.confirmCommitted(prepared) !== true)
        throw new Error("Native journal continuity was not confirmed");
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  }

  const readControl = () => {
    const control = controlSchema.parse(read("control"));
    if (Boolean(control.witnessRevision) !== Boolean(witness))
      throw new Error("Native journal witness binding invalid");
    return control;
  };
  function witnessAgrees(control: Control, settleCommitted = false) {
    if (!witness) return true;
    try {
      const expected = controlAuthority(control);
      return (
        (settleCommitted ? witness.confirmCommitted(expected) : witness.isCurrent(expected)) ===
        true
      );
    } catch {
      return false;
    }
  }
  function load(allowMissingContent = false, control = readControl()) {
    const raw = read("content");
    const contentMissing = raw === undefined;
    const content = allowMissingContent && contentMissing ? empty() : contentSchema.parse(raw);
    if (!control.goalSaved || content.goalRevision !== control.goal.revision) {
      content.goal = null;
      content.goalRevision = null;
    }
    return { control, content, contentMissing };
  }
  const save = ({ control, content }: State) => {
    write("control", controlSchema.parse(control));
    write("content", contentSchema.parse(content));
  };
  function writeHold(control: Control, held: boolean) {
    control.held = held;
    control.attempt = null;
    control.checked = null;
    renew(control);
    write("control", control);
  }

  function deferMissingHeldContent(control: Control) {
    if (!control.held || db.prepare("SELECT 1 FROM journal WHERE slot = 'content'").get())
      return false;
    // Let the vault sweep run without holding a journal lease needed by recovery.
    if (control.attempt) writeHold(control, true);
    return true;
  }

  try {
    if (db.prepare("PRAGMA journal_mode = WAL").get()?.journal_mode !== "wal")
      throw new Error("Native transaction log unavailable");
    db.exec("PRAGMA synchronous = FULL; PRAGMA temp_store = MEMORY; PRAGMA trusted_schema = OFF;");
    transaction(
      () => {
        if (initialize) {
          db.exec(
            "CREATE TABLE journal (slot TEXT PRIMARY KEY CHECK(slot IN ('control','content')), envelope BLOB NOT NULL) STRICT",
          );
          save({
            control: {
              stamp: randomUUID(),
              witnessRevision: witness ? randomUUID() : null,
              goal: newChoice(),
              readings: newChoice(),
              goalSaved: false,
              permits: [],
              held: true,
              checked: null,
              attempt: null,
              erasure: null,
            },
            content: empty(),
          });
        } else {
          // A restart is not evidence that the prior access window is safe to resume.
          writeHold(readControl(), true);
        }
      },
      assertStartupIdentity,
      initialize,
    );
    for (const file of storeFiles) verifyPath(file, false);
    boundFiles = storeFiles.map((file) => nativeIdentity(file, false));
    assertOpenScope();
  } catch (error) {
    secret.fill(0);
    db.close();
    throw error;
  }

  function command(actor: string, input: unknown): CommandResult {
    if (actor !== owner) return { status: 403 };
    const parsed = commandSchema.safeParse(input);
    if (!parsed.success) return { status: 400 };
    const request = parsed.data;
    return transaction<CommandResult>(() => {
      const control = readControl();
      if (!witnessAgrees(control)) throw new Error("Native journal continuity unavailable");
      if (control.erasure) return { status: 403 };
      const at = clock();
      const deadline = coldContinuityRequired ? null : expiry(control, at);
      const action = request.action;
      if (deadline === null && !["read", "disable", "deleteGoal", "deleteReading"].includes(action))
        return { status: 403 };
      // Held rights can use verified current control even if the content slot is absent.
      const state = load(Boolean(witness) && deadline === null, control);
      const { content, contentMissing } = state;
      const pruned = prune(state, at);
      if (action === "export") {
        if (
          !currentChoice(control.goal, noticeVersion) &&
          !currentChoice(control.readings, noticeVersion)
        )
          return { status: 409 };
        if (
          request.goalRevision !== control.goal.revision ||
          request.readingsRevision !== control.readings.revision
        )
          return { status: 409 };
      } else if (action !== "read") {
        const feature =
          "feature" in request
            ? request.feature
            : action === "setGoal" || action === "deleteGoal"
              ? "goal"
              : "readings";
        const selected = control[feature];
        if (
          request.revision !== selected.revision ||
          (action === "enable" ? selected.since !== null : selected.since === null)
        )
          return { status: 409 };
        if (action === "enable" || action === "disable") {
          selected.since = action === "enable" ? at : null;
          selected.notice = action === "enable" ? request.notice : null;
          selected.revision = randomUUID();
          if (feature === "goal") {
            control.goalSaved = false;
            content.goal = null;
            content.goalRevision = null;
          } else {
            control.permits = [];
            content.readings = [];
          }
        } else if (action === "setGoal" || action === "deleteGoal") {
          if (action === "setGoal" && !currentChoice(selected, noticeVersion))
            return { status: 409 };
          content.goal = action === "setGoal" ? request.goal : null;
          control.goalSaved = action === "setGoal";
          selected.revision = randomUUID();
          content.goalRevision = control.goalSaved ? selected.revision : null;
        } else {
          if (action !== "deleteReading" && !currentChoice(selected, noticeVersion))
            return { status: 409 };
          if ("reading" in request && !readingInWindow(request.reading, at)) return { status: 400 };
          if (action === "addReading") {
            if (control.permits.length >= journalLimit) return { status: 429 };
            const id = randomUUID();
            const revision = randomUUID();
            control.permits.push({
              id,
              revision,
              until: Date.parse(request.reading.at) + retentionMs,
            });
            content.readings.push({ id, revision, reading: request.reading });
          } else {
            const permit = control.permits.find(({ id }) => id === request.id);
            if (!permit || permit.revision !== request.entryRevision) return { status: 409 };
            if (action === "deleteReading") {
              control.permits = control.permits.filter(({ id }) => id !== request.id);
              content.readings = content.readings.filter(({ id }) => id !== request.id);
            } else {
              const entry = content.readings.find(({ id }) => id === request.id);
              if (!entry || entry.revision !== permit.revision) return { status: 409 };
              permit.revision = randomUUID();
              permit.until = Math.min(permit.until, Date.parse(request.reading.at) + retentionMs);
              entry.revision = permit.revision;
              entry.reading = request.reading;
            }
          }
        }
        renew(control);
      }
      if (pruned || (action !== "read" && action !== "export")) {
        // Keep the absence explicit; only a verified restore may repopulate the slot.
        if (contentMissing) write("control", controlSchema.parse(control));
        else save(state);
      }
      const until =
        deadline === null
          ? null
          : new Date(Math.min(deadline, ...control.permits.map((p) => p.until))).toISOString();
      return {
        status: 200,
        stamp: control.stamp,
        state: summary(state, deadline === null, noticeVersion),
        expiresAt: until,
        ...(deadline === null ? { maintenancePaused: true } : {}),
      };
    });
  }

  return {
    command,
    verifyWitnessedHold(actor: string) {
      if (actor !== owner || !witness) return false;
      assertOpenScope();
      const control = readControl();
      return control.held && !control.attempt && witnessAgrees(control, true);
    },
    confirm(actor: string, stamp: string, until: string | null) {
      if (actor !== owner) return false;
      try {
        assertOpenScope();
      } catch {
        return false;
      }
      const control = readControl();
      const at = clock();
      return (
        !control.erasure &&
        witnessAgrees(control) &&
        stamp === control.stamp &&
        (until === null ||
          (!coldContinuityRequired && expiry(control, at) !== null && Date.parse(until) > at))
      );
    },
    setHold(held: boolean) {
      return transaction(() => {
        const control = readControl();
        if (control.erasure || (!held && (coldContinuityRequired || !witnessAgrees(control))))
          return false;
        if (held || control.held !== held) writeHold(control, held);
        return true;
      });
    },
    async releaseColdHold(
      actor: string,
      verifyCurrentControl?: (authorityDigest: string) => boolean | Promise<boolean>,
    ) {
      if (actor !== owner || !coldContinuityRequired || (!verifyCurrentControl && !witness))
        return false;
      assertOpenScope();
      const control = readControl();
      if (!restoreHeld(control)) return false;
      const authority = controlAuthority(control);
      try {
        if (verifyCurrentControl && (await verifyCurrentControl(authority)) !== true) return false;
      } catch {
        return false;
      }
      const released = transaction(() => {
        const current = readControl();
        if (
          !coldContinuityRequired ||
          !restoreHeld(current) ||
          current.stamp !== control.stamp ||
          controlAuthority(current) !== authority ||
          !witnessAgrees(current, true)
        )
          return false;
        if (load(true, current).contentMissing) {
          // A verified, fully withdrawn journal has nothing left to recover.
          if (
            !witness ||
            current.goal.since !== null ||
            current.readings.since !== null ||
            current.goalSaved ||
            current.permits.length !== 0
          )
            return false;
          current.goal = newChoice();
          current.readings = newChoice();
          write("content", empty());
        }
        writeHold(current, false);
        return true;
      });
      if (released) coldContinuityRequired = false;
      return released;
    },
    beginMaintenance() {
      return transaction(() => {
        const control = readControl();
        if (control.erasure || deferMissingHeldContent(control)) return;
        const at = clock();
        if (control.attempt && control.attempt.at > at - attemptMs) return;
        control.attempt = { id: randomUUID(), at, pruned: false };
        control.checked = null;
        renew(control);
        write("control", control);
        return control.attempt.id;
      });
    },
    pruneMaintenance(id: string) {
      return transaction(() => {
        const control = readControl();
        const at = clock();
        const attempt = currentAttempt(control, id, at);
        if (!attempt || deferMissingHeldContent(control) || attempt.pruned) return;
        const state = load(false, control);
        const removed = prune(state, at);
        attempt.pruned = true;
        save(state);
        return removed;
      });
    },
    passMaintenance(id: string) {
      return transaction(() => {
        const control = readControl();
        const at = clock();
        if (
          !currentAttempt(control, id, at)?.pruned ||
          deferMissingHeldContent(control) ||
          !witnessAgrees(control)
        )
          return false;
        control.attempt = null;
        control.checked = at;
        renew(control);
        write("control", control);
        return true;
      });
    },
    capture(actor: string, attempt: string) {
      if (actor !== owner) return;
      return transaction(() => {
        const control = readControl();
        const at = clock();
        const lease = currentAttempt(control, attempt, at);
        if (!lease?.pruned) return;
        // A held store can retire data, but cannot create a new copy of it.
        if (control.held || coldContinuityRequired || !witnessAgrees(control)) return null;
        const state = load(false, control);
        if (prune(state, at)) save(state);
        const snapshot = archiveSchema.parse({
          version: 1,
          format: "owned-windows-native",
          installation,
          owner,
          noticeVersion,
          capturedAt: new Date(at).toISOString(),
          state: summary(state, false, noticeVersion),
        });
        captureAnchors.set(snapshot, {
          attempt,
          stamp: control.stamp,
          capturedAt: at,
          expiresAt: Math.min(lease.at + attemptMs, ...control.permits.map(({ until }) => until)),
        });
        return snapshot;
      });
    },
    publishCapture(actor: string, attempt: string, snapshot: CapturedArchive, publish: () => void) {
      const anchor = captureAnchors.get(snapshot);
      if (actor !== owner || !anchor || anchor.attempt !== attempt) return false;
      captureAnchors.delete(snapshot);
      return transaction(() => {
        const control = readControl();
        const at = clock();
        if (
          control.held ||
          coldContinuityRequired ||
          control.stamp !== anchor.stamp ||
          at < anchor.capturedAt ||
          at >= anchor.expiresAt ||
          !currentAttempt(control, attempt, at)?.pruned ||
          !witnessAgrees(control)
        )
          return false;
        assertOpenScope();
        // The authorized publication and any journal mutation are serialized.
        publish();
        return true;
      });
    },
    prepareArchiveRestore(actor: string): RestoreAnchor | undefined {
      if (actor !== owner) return;
      assertOpenScope();
      const control = readControl();
      if (!restoreHeld(control) || !witnessAgrees(control, true)) return;
      const anchor = Object.freeze({ stamp: control.stamp, authority: controlAuthority(control) });
      restoreAnchors.add(anchor);
      return anchor;
    },
    restore(actor: string, source: unknown, anchor: RestoreAnchor | undefined) {
      if (actor !== owner || !anchor || !restoreAnchors.delete(anchor)) return;
      const archive = archiveSchema.safeParse(source);
      if (
        !archive.success ||
        archive.data.owner !== owner ||
        archive.data.installation !== installation ||
        archive.data.noticeVersion !== noticeVersion ||
        !hasCurrentJournalChoice(archive.data.state)
      )
        return;
      return transaction(() => {
        const control = readControl();
        const at = clock();
        const captured = Date.parse(archive.data.capturedAt);
        if (
          !restoreHeld(control) ||
          !witnessAgrees(control) ||
          control.stamp !== anchor.stamp ||
          controlAuthority(control) !== anchor.authority ||
          captured > at ||
          captured <= at - 7 * 24 * hour
        )
          return;
        const state = load(true, control);
        const { content } = state;
        prune(state, at);
        const incoming = archive.data.state;
        let goals = 0;
        let readings = 0;
        if (
          !content.goal &&
          currentChoice(control.goal, noticeVersion) &&
          control.goal.since !== null &&
          control.goal.since <= captured &&
          control.goalSaved &&
          incoming.goalChoice.revision === control.goal.revision &&
          !incoming.goalChoice.needsReview &&
          incoming.goal
        ) {
          content.goal = incoming.goal;
          content.goalRevision = control.goal.revision;
          goals = 1;
        }
        if (
          currentChoice(control.readings, noticeVersion) &&
          control.readings.since !== null &&
          control.readings.since <= captured &&
          incoming.readingsChoice.revision === control.readings.revision &&
          !incoming.readingsChoice.needsReview
        ) {
          const exists = new Set(content.readings.map(({ id }) => id));
          const permits = new Map(control.permits.map((p) => [p.id, p]));
          for (const entry of incoming.readings) {
            const permit = permits.get(entry.id);
            const measured = Date.parse(entry.reading.at);
            if (
              !exists.has(entry.id) &&
              permit?.revision === entry.revision &&
              measured <= captured &&
              permit.until > at &&
              permit.until <= measured + retentionMs
            ) {
              content.readings.push(entry);
              exists.add(entry.id);
              readings++;
            }
          }
        }
        renew(control);
        save(state);
        return { goals, readings };
      });
    },
    holdErasure(actor: string) {
      if (actor !== owner) return;
      return transaction(() => {
        const control = readControl();
        if (!witnessAgrees(control)) return;
        if (!control.erasure) {
          control.erasure = { id: randomUUID(), purged: false, acknowledged: false };
          control.held = true;
          control.checked = null;
          control.attempt = null;
          renew(control);
          write("control", control);
        }
        return control.erasure.id;
      });
    },
    erasureState(actor: string) {
      if (actor !== owner) return;
      assertOpenScope();
      const control = readControl();
      return control.erasure && witnessAgrees(control, true) ? control.erasure : undefined;
    },
    purgeErasure(actor: string, id: string) {
      if (actor !== owner) return false;
      return transaction(() => {
        const control = readControl();
        if (control.erasure?.id !== id || !witnessAgrees(control)) return false;
        if (!control.erasure.purged) {
          control.erasure.purged = true;
          control.goal = newChoice();
          control.readings = newChoice();
          control.goalSaved = false;
          control.permits = [];
          renew(control);
          save({ control, content: empty() });
        }
        return true;
      });
    },
    acknowledgeErasure(actor: string, id: string) {
      if (actor !== owner) return false;
      return transaction(() => {
        const control = readControl();
        const operation = control.erasure;
        if (operation?.id !== id || !operation.purged || !witnessAgrees(control)) return false;
        if (!operation.acknowledged) {
          operation.acknowledged = true;
          write("control", control);
        }
        return true;
      });
    },
    close() {
      if (closed) return;
      closed = true;
      secret.fill(0);
      db.close();
    },
  };
}

export type WindowsJournalStore = ReturnType<typeof openWindowsJournalStore>;
