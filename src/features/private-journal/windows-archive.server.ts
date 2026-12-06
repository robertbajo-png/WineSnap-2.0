import { spawn } from "node:child_process";
import { linkSync, lstatSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import { journalLimit, uuid } from "./domain";
import { journalPowerShellEnvironment } from "./windows-diagnostics.server";
import type { WindowsJournalStore } from "./windows-store.server";
import { nativeIdentity, requireNativeIdentity } from "./windows-store-path.server";

const payloadLimit = 256 * 1024;
const frameLimit = 360 * 1024;
export const windowsJournalArchiveName = /^journal-\d{8}-\d{9}\.wsj$/;
const captureRequest = z.strictObject({ request: z.literal("capture") });
const publishRequest = z.strictObject({
  request: z.literal("publish"),
  pending: z.string().regex(/^pending-[a-f0-9]{32}\.sealed$/),
  archive: z.string().regex(windowsJournalArchiveName),
});
const childReport = z.strictObject({
  report: z.strictObject({
    completed: z.boolean(),
    databasePruned: z.boolean(),
    expiredArchivesRemoved: z.number().int().min(0).max(32),
    pendingRemoved: z.number().int().min(0).max(64),
    fileFailures: z.number().int().min(0).max(64),
    prunedReadings: z.number().int().min(0).max(journalLimit),
    archiveWritten: z.boolean(),
    phase: z.enum(["vault", "retire_files", "expire_readings", "capture", "done"]),
  }),
});
const recovery = z.strictObject({
  bytes: z
    .base64()
    .min(4)
    .max(4 * Math.ceil(payloadLimit / 3)),
});

function archiveName(capturedAt: string) {
  const date = capturedAt.slice(0, 10).replaceAll("-", "");
  const time = capturedAt.slice(11, 23).replace(/[:.]/g, "");
  return `journal-${date}-${time}.wsj`;
}

type ArchiveOptions = {
  powershell: string;
  worker: string;
  vaultRoot: string;
  installation: string;
  owner: string;
  currentStore: () => WindowsJournalStore | undefined;
  // Compare with independent trusted evidence of the active owner and current permits.
  verifyCurrentControl: (authorityDigest: string) => boolean | Promise<boolean>;
};

function archivePipe(powershell: string, worker: string) {
  const env = journalPowerShellEnvironment();
  return async (
    request: object,
    onFrame: (frame: unknown, send: (frame: object) => void) => boolean,
  ) => {
    const child = spawn(powershell, ["-NoProfile", "-NonInteractive", "-File", worker], {
      cwd: dirname(worker),
      env,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    const exited = new Promise((resolve) => child.once("close", resolve));
    child.on("error", () => {});
    child.stdin.on("error", () => child.kill());
    let outputSize = 0;
    child.stdout.on("data", (part: Buffer) => {
      outputSize += part.length;
      if (outputSize > frameLimit) child.kill();
    });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const timeout = setTimeout(() => child.kill(), 30_000);
    const send = (frame: object) => {
      const line = JSON.stringify(frame) + "\n";
      if (Buffer.byteLength(line) > frameLimit || child.stdin.destroyed)
        throw new Error("Native archive pipe refused");
      child.stdin.write(line);
    };
    try {
      send(request);
      let final: unknown;
      for await (const line of lines) {
        if (final !== undefined || !line || outputSize > frameLimit)
          throw new Error("Native archive pipe refused");
        const frame: unknown = JSON.parse(line);
        if (onFrame(frame, send)) {
          final = frame;
          child.stdin.end();
        }
      }
      if ((await exited) !== 0 || final === undefined || outputSize > frameLimit)
        throw new Error("Native archive worker failed");
      return final;
    } finally {
      lines.close();
      child.stdin.destroy();
      child.kill();
      await exited;
      clearTimeout(timeout);
    }
  };
}

export function createWindowsJournalArchive({
  powershell,
  worker,
  vaultRoot,
  installation,
  owner,
  currentStore,
  verifyCurrentControl,
}: ArchiveOptions) {
  if (
    process.platform !== "win32" ||
    ![powershell, worker, vaultRoot].every((path) => /^[a-z]:\\/i.test(path))
  )
    throw new Error("Absolute Windows archive paths required");
  const binding = {
    protocol: "winesnap-native-archive-v3",
    root: vaultRoot,
    installation: uuid.parse(installation),
  };
  uuid.parse(owner);
  const exchange = archivePipe(powershell, worker);
  const archives = join(vaultRoot, "archives");
  let busy = false;

  return {
    async tick() {
      const refused = { completed: false as const, healthPublished: false as const };
      if (busy) return refused;
      busy = true;
      try {
        let store: WindowsJournalStore | undefined;
        let attempt: string | undefined;
        let prunedReadings: number | undefined;
        try {
          store = currentStore();
          attempt = store?.beginMaintenance();
          if (store && attempt) prunedReadings = store.pruneMaintenance(attempt);
        } catch {
          /* The vault can still retire files when the store cannot be read. */
        }
        let askedForCapture = false;
        let askedForPublish = false;
        let published = false;
        let snapshot: ReturnType<WindowsJournalStore["capture"]>;
        let directory: ReturnType<typeof nativeIdentity> | undefined;
        const response = await exchange(
          { ...binding, action: "tick", prunedReadings: prunedReadings ?? null },
          (frame, send) => {
            const publication = publishRequest.safeParse(frame);
            if (publication.success) {
              const { pending, archive } = publication.data;
              if (
                !snapshot ||
                !directory ||
                !store ||
                !attempt ||
                askedForPublish ||
                archive !== archiveName(snapshot.capturedAt)
              )
                throw new Error("Unexpected native archive publication");
              askedForPublish = true;
              const destination = directory;
              try {
                if (currentStore() === store) {
                  const path = join(archives, pending);
                  const staged = nativeIdentity(path, false);
                  published = store.publishCapture(owner, attempt, snapshot, () => {
                    requireNativeIdentity(destination);
                    requireNativeIdentity(staged);
                    const file = lstatSync(path);
                    if (file.nlink !== 1 || file.size <= 28 || file.size > payloadLimit + 28)
                      throw new Error("Private archive staging refused");
                    // This is the only publication point. Never replace an existing archive.
                    linkSync(path, join(archives, archive));
                    try {
                      unlinkSync(path);
                    } catch {
                      // The worker still owns and retires its staging name.
                    }
                  });
                }
              } catch {
                published = false;
              }
              send({ published });
              return false;
            }
            if (!captureRequest.safeParse(frame).success) return true;
            if (
              askedForCapture ||
              prunedReadings === undefined ||
              !store ||
              !attempt ||
              currentStore() !== store
            )
              throw new Error("Unexpected native capture request");
            askedForCapture = true;
            snapshot = store.capture(owner, attempt);
            if (snapshot === null) {
              send({ deferred: true });
              return false;
            }
            if (!snapshot) throw new Error("Native capture refused");
            directory = nativeIdentity(archives, true);
            const bytes = Buffer.from(JSON.stringify(snapshot));
            try {
              if (!bytes.length || bytes.length > payloadLimit)
                throw new Error("Snapshot too large");
              send({ bytes: bytes.toString("base64") });
            } finally {
              bytes.fill(0);
            }
            return false;
          },
        );
        const { report } = childReport.parse(response);
        if (report.archiveWritten !== published) return refused;
        const healthPublished =
          report.completed &&
          report.phase === "done" &&
          report.databasePruned &&
          report.prunedReadings === prunedReadings &&
          report.fileFailures === 0 &&
          !!store &&
          !!attempt &&
          currentStore() === store &&
          store.passMaintenance(attempt);
        return { ...report, completed: healthPublished, healthPublished };
      } catch {
        return refused;
      } finally {
        busy = false;
      }
    },

    async restore(archive: string) {
      const refused = { completed: false as const };
      if (busy || !windowsJournalArchiveName.test(archive)) return refused;
      busy = true;
      let plaintext: Buffer | undefined;
      try {
        const store = currentStore();
        if (!store) return refused;
        const anchor = store.prepareArchiveRestore(owner);
        if (!anchor || (await verifyCurrentControl(anchor.authority)) !== true) return refused;
        const frame = await exchange({ ...binding, action: "read", archive }, () => true);
        plaintext = Buffer.from(recovery.parse(frame).bytes, "base64");
        if (!plaintext.length || plaintext.length > payloadLimit) return refused;
        if ((await verifyCurrentControl(anchor.authority)) !== true || currentStore() !== store)
          return refused;
        const source: unknown = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(plaintext),
        );
        const result = store.restore(owner, source, anchor);
        return result ? { completed: true as const, ...result } : refused;
      } catch {
        return refused;
      } finally {
        plaintext?.fill(0);
        busy = false;
      }
    },
  };
}
