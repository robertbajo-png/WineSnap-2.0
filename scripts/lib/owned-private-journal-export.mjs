import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { link, lstat, open, realpath, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const windowsEnvironment = new Set([
  "appdata",
  "localappdata",
  "onedrive",
  "onedrivecommercial",
  "onedriveconsumer",
  "path",
  "pathext",
  "systemroot",
  "temp",
  "tmp",
  "userprofile",
  "windir",
]);
export const privateJournalReplyLimit = 256 * 1024;
export const privateJournalExportName = /^winesnap-journal-\d{8}-\d{6}-[a-f0-9]{32}\.json$/;

async function assertDirectory(directory, expected) {
  const actual = await realpath(directory);
  const normalize = (path) => (process.platform === "win32" ? path.toLowerCase() : path);
  const stat = await lstat(directory, { bigint: true });
  if (
    normalize(actual) !== normalize(directory) ||
    !stat.isDirectory() ||
    stat.ino === 0n ||
    (expected && (stat.dev !== expected.dev || stat.ino !== expected.ino))
  )
    throw new Error("Protected export directory changed");
  return stat;
}

export async function preparePrivateJournalExportWriter(directory, verifyDirectory) {
  if (!isAbsolute(directory) || typeof verifyDirectory !== "function")
    throw new Error("Protected export destination required");
  directory = resolve(directory);
  let prepared;
  try {
    prepared = await assertDirectory(directory);
    const startup = AbortSignal.timeout(20000);
    await verifyDirectory(directory, startup);
    startup.throwIfAborted();
    await assertDirectory(directory, prepared);
  } catch {
    throw new Error("Protected export destination was not verified");
  }
  return async (bytes, { signal, confirm }) => {
    if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > privateJournalReplyLimit)
      throw new Error("Private export size refused");
    signal.throwIfAborted();
    const original = await assertDirectory(directory, prepared);
    await verifyDirectory(directory, signal);
    signal.throwIfAborted();
    if (!(await confirm())) return undefined;
    signal.throwIfAborted();
    await assertDirectory(directory, original);

    const time = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
    const name = `winesnap-journal-${time}-${randomUUID().replaceAll("-", "")}.json`;
    const temporary = join(directory, "." + name + ".pending");
    const file = await open(temporary, "wx", 0o600);
    try {
      try {
        signal.throwIfAborted();
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      await assertDirectory(directory, original);
      await verifyDirectory(directory, signal);
      signal.throwIfAborted();
      if (!(await confirm())) return undefined;
      await assertDirectory(directory, original);
      signal.throwIfAborted();
      // Publish the complete file without replacing an existing export.
      await link(temporary, join(directory, name));
      return name;
    } finally {
      await assertDirectory(directory, original);
      await unlink(temporary);
    }
  };
}

export async function verifyWindowsPrivateJournalExportDirectory(directory, signal) {
  if (process.platform !== "win32") throw new Error("A local Windows destination is required");
  const pwsh = join(
    homedir(),
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
  );
  const script = fileURLToPath(
    new URL("../check-owned-private-journal-export-directory.ps1", import.meta.url),
  );
  const { stdout } = await exec(
    pwsh,
    ["-NoProfile", "-NonInteractive", "-File", script, "-Directory", directory],
    {
      env: Object.fromEntries(
        Object.entries(process.env).filter(([name]) => windowsEnvironment.has(name.toLowerCase())),
      ),
      windowsHide: true,
      timeout: 18000,
      maxBuffer: 8192,
      signal,
    },
  );
  if (stdout.trim() !== "private_journal_export_path_verified")
    throw new Error("Protected export destination refused");
}

// Do not provision directories from a request. The local operator must first prepare this one.
export function prepareWindowsPrivateJournalExportWriter() {
  return preparePrivateJournalExportWriter(
    join(homedir(), "WineSnapOwned", "private-journal-exports"),
    verifyWindowsPrivateJournalExportDirectory,
  );
}
