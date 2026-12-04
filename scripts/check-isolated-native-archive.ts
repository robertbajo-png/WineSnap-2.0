import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { journalDays } from "../src/features/private-journal/domain";
import { createWindowsJournalArchive } from "../src/features/private-journal/windows-archive.server";
import {
  openWindowsJournalStore,
  type WindowsJournalStore,
} from "../src/features/private-journal/windows-store.server";

assert.equal(process.platform, "win32");
assert.equal(process.argv.length, 2);
const pwsh = join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
);
const worker = fileURLToPath(new URL("./run-owned-native-journal-archive.ps1", import.meta.url));
const vault = fileURLToPath(new URL("./lib/owned-private-journal-vault.ps1", import.meta.url));
const copyScope = fileURLToPath(
  new URL("./lib/owned-native-journal-copy-scope.ps1", import.meta.url),
);
const out = resolve("dist");
await mkdir(out, { recursive: true });
assert.equal((await realpath(out)).toLowerCase(), out.toLowerCase());
assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(out));
const directory = join(out, "native-archive-fixture-" + randomUUID());
const archiveRoot = join(directory, "vault");
const keyRoot = join(directory, "store-key");
const archiveDir = join(archiveRoot, "archives");
const filename = join(directory, "journal-native.sqlite");
const installation = randomUUID();
const owner = randomUUID();
const revision = randomUUID();
const hour = 3_600_000;
let now = Date.now() - hour;
let store: WindowsJournalStore | undefined;
let attestation: (authority: string) => boolean = () => false;
let created = false;
const report: Record<string, unknown> = { synthetic: true, phase: "setup" };

function native(code: string, path = directory, folder = false) {
  return execFileSync(
    pwsh,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `
    $ErrorActionPreference='Stop'; . $env:FIXTURE_LIB; ${code}
  `,
    ],
    {
      windowsHide: true,
      timeout: 15_000,
      maxBuffer: 4096,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([name]) =>
            /^(systemroot|windir|temp|tmp|userprofile|localappdata|onedrive\w*)$/i.test(name),
          ),
        ),
        FIXTURE_LIB: vault,
        FIXTURE_COPY: copyScope,
        FIXTURE_DIR: directory,
        FIXTURE_KEY: keyRoot,
        FIXTURE_ARCHIVE: archiveRoot,
        FIXTURE_ID: installation,
        FIXTURE_OWNER: owner,
        FIXTURE_REVISION: revision,
        FIXTURE_PATH: path,
        FIXTURE_FOLDER: folder ? "yes" : "no",
      },
    },
  );
}

function open(initialize = false) {
  const output = native(`
    if (-not [Console]::IsOutputRedirected) { throw 'Private fixture pipe required' }
    $key=Open-OwnedJournalVault $env:FIXTURE_KEY $env:FIXTURE_ID
    try { [Console]::Write([Convert]::ToBase64String($key.Key)) } finally { Close-OwnedJournalVault $key }
  `);
  const key = Buffer.from(output.toString("ascii"), "base64");
  output.fill(0);
  try {
    return openWindowsJournalStore({
      directory,
      installation,
      owner,
      key,
      initialize,
      now: () => now,
      verifyPath(path, folder) {
        assert.equal(folder ? path : dirname(path), directory);
        native(
          "$null=Assert-OwnedJournalPrivate $env:FIXTURE_PATH ($env:FIXTURE_FOLDER -eq 'yes')",
          path,
          folder,
        );
      },
      verifyStoreScope(path) {
        assert.equal(path, directory);
        native(
          ". $env:FIXTURE_COPY; Assert-OwnedNativeJournalStoreScope $env:FIXTURE_PATH",
          path,
          true,
        );
      },
    });
  } finally {
    key.fill(0);
  }
}

function command(input: object = { action: "read" }) {
  assert.ok(store);
  const result = store.command(owner, input);
  assert.equal(result.status, 200);
  return result;
}

function add(value: string, at: number) {
  const revision = command().state.readingsChoice.revision;
  const reading = {
    method: "blood",
    unit: "mmol/L",
    value,
    at: new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
  const entry = command({ action: "addReading", revision, reading }).state.readings.find(
    (e) => e.reading.value === value,
  );
  assert.ok(entry);
  return entry;
}

function loseContent() {
  assert.ok(store);
  store.close();
  const db = new DatabaseSync(filename);
  try {
    db.exec("DELETE FROM journal WHERE slot='content'");
  } finally {
    db.close();
  }
  store = open();
}

async function removeFile(path: string) {
  assert.equal((await realpath(path)).toLowerCase(), path.toLowerCase());
  assert.ok((await lstat(path)).isFile());
  await unlink(path);
}

async function cleanup() {
  store?.close();
  if (!created) return;
  assert.equal((await realpath(directory)).toLowerCase(), directory.toLowerCase());
  for (const root of [archiveRoot, keyRoot]) {
    assert.equal((await realpath(root)).toLowerCase(), root.toLowerCase());
    const archives = join(root, "archives");
    for (const name of await readdir(archives)) {
      assert.match(name, /^(journal-\d{8}-\d{9}\.wsj|fixture-invalid\.sealed)$/);
      await removeFile(join(archives, name));
    }
    await rmdir(archives);
    for (const name of await readdir(root)) {
      assert.match(name, /^(anchor\.dpapi|operation\.lock|pending-[a-f0-9]{32}\.sealed)$/);
      await removeFile(join(root, name));
    }
    await rmdir(root);
  }
  for (const name of await readdir(directory)) {
    assert.match(name, /^journal-native\.sqlite(?:-wal|-shm|-journal)?$/);
    await removeFile(join(directory, name));
  }
  await rmdir(directory);
}

try {
  native("$null=New-OwnedJournalDirectory $env:FIXTURE_DIR");
  created = true;
  native(`
    $old = { [DateTimeOffset]::UtcNow.AddDays(-8) }
    Initialize-OwnedJournalVault $env:FIXTURE_KEY $env:FIXTURE_ID
    Initialize-OwnedJournalVault $env:FIXTURE_ARCHIVE $env:FIXTURE_ID -Clock $old -Native
    $capture = {
      $snapshot = @{version=1; format='owned-windows-native'; installation=$env:FIXTURE_ID; owner=$env:FIXTURE_OWNER
        capturedAt=((& $old).UtcDateTime.ToString('o')); state=@{goal=@{period='meal'; grams='313.123'}; readings=@()
          goalChoice=@{enabled=$true; revision=$env:FIXTURE_REVISION}; readingsChoice=@{enabled=$false; revision=$env:FIXTURE_REVISION}}}
      return ,([Text.Encoding]::UTF8.GetBytes(($snapshot | ConvertTo-Json -Compress -Depth 6)))
    }
    $result=Invoke-OwnedJournalMaintenance $env:FIXTURE_ARCHIVE $env:FIXTURE_ID { 0 } $capture -Clock $old -Native
    if (-not $result.archiveWritten) { throw 'Expected an expired synthetic archive' }
  `);
  const archives = createWindowsJournalArchive({
    powershell: pwsh,
    worker,
    vaultRoot: archiveRoot,
    installation,
    owner,
    currentStore: () => store,
    verifyCurrentControl: (authority) => attestation(authority),
  });
  const [expired] = await readdir(archiveDir);
  assert.ok(expired);
  report.phase = "retire_without_store";
  store = open(true);
  const emptyAnchor = store.prepareArchiveRestore(owner);
  assert.ok(emptyAnchor);
  attestation = (authority) => authority === emptyAnchor.authority;
  assert.equal((await archives.restore(expired)).completed, false);
  store.close();
  store = undefined;
  attestation = () => false;
  const retirement = await archives.tick();
  assert.equal(retirement.completed, false);
  assert.ok("expiredArchivesRemoved" in retirement && retirement.expiredArchivesRemoved === 1);
  assert.deepEqual(await readdir(archiveDir), []);
  report.retiredArchiveWithoutStore = true;

  report.phase = "protected_capture";
  const legacyVault = createWindowsJournalArchive({
    powershell: pwsh,
    worker,
    vaultRoot: keyRoot,
    installation,
    owner,
    currentStore: () => undefined,
    verifyCurrentControl: () => false,
  });
  const incompatible = await legacyVault.tick();
  assert.ok("phase" in incompatible && incompatible.phase === "vault" && !incompatible.completed);
  store = open();
  assert.equal((await archives.tick()).completed, true);
  assert.equal(command().maintenancePaused, true);
  assert.equal(store.setHold(false), false);
  assert.equal(
    await store.releaseColdHold(owner, (digest) => digest === emptyAnchor.authority),
    true,
  );
  assert.equal(command().maintenancePaused, true);
  assert.equal((await archives.tick()).completed, true);
  report.verifiedColdReleaseStillRequiredFreshMaintenance = true;
  const goal = command({
    action: "enable",
    feature: "goal",
    notice: 1,
    revision: command().state.goalChoice.revision,
  });
  command({
    action: "setGoal",
    revision: goal.state.goalChoice.revision,
    goal: { period: "meal", grams: "311.997" },
  });
  command({
    action: "enable",
    feature: "readings",
    notice: 1,
    revision: command().state.readingsChoice.revision,
  });
  const valid = add("911.101", now - 60_000);
  const deleted = add("911.102", now - 65_000);
  const edited = add("911.103", now - 70_000);
  add("911.104", now - journalDays * 24 * hour + 60_000);
  assert.equal((await archives.tick()).completed, true);
  const names = await readdir(archiveDir);
  assert.equal(names.length, 1);
  const [archive] = names;
  const sealed = await readFile(join(archiveDir, archive));
  assert.ok(
    sealed.length > 28 &&
      !sealed.includes("911.101") &&
      !sealed.includes("311.997") &&
      !sealed.includes(owner),
  );
  assert.equal((await archives.tick()).completed, true);
  assert.deepEqual(await readdir(archiveDir), names);
  report.protectedCaptureAndDailyLimit = true;

  report.phase = "cold_after_failed_tick";
  const readings = command().state.readingsChoice.revision;
  command({
    action: "deleteReading",
    revision: readings,
    id: deleted.id,
    entryRevision: deleted.revision,
  });
  command({
    action: "editReading",
    revision: readings,
    id: edited.id,
    entryRevision: edited.revision,
    reading: { ...edited.reading, value: "911.105" },
  });
  const blocked = join(archiveDir, "fixture-invalid.sealed");
  await writeFile(blocked, "invalid synthetic entry", { flag: "wx" });
  now += 2 * 60_000;
  const failed = await archives.tick();
  assert.equal(failed.completed, false);
  assert.ok("fileFailures" in failed && failed.fileFailures === 1 && failed.prunedReadings === 1);
  assert.equal(command().maintenancePaused, true);
  await removeFile(blocked);
  assert.equal((await archives.tick()).completed, false);
  now += 6 * 60_000;
  assert.equal((await archives.tick()).completed, true);
  report.failedTickHeldUntilFreshMaintenance = true;

  report.phase = "selective_recovery";
  assert.equal((await archives.restore(archive)).completed, false);
  store.setHold(true);
  const beforeLoss = store.prepareArchiveRestore(owner);
  assert.ok(beforeLoss);
  loseContent();
  const reopened = store.prepareArchiveRestore(owner);
  assert.ok(reopened);
  assert.equal(reopened.authority, beforeLoss.authority);
  assert.notEqual(reopened.stamp, beforeLoss.stamp);
  assert.equal((await archives.restore(archive)).completed, false);
  let checks = 0;
  attestation = (authority) => authority === beforeLoss.authority && ++checks === 1;
  assert.equal((await archives.restore(archive)).completed, false);
  assert.equal(checks, 2);
  checks = 0;
  attestation = (authority) => {
    if (authority !== beforeLoss.authority || !store) return false;
    if (++checks === 2) assert.equal(store.setHold(true), true);
    return true;
  };
  assert.equal((await archives.restore(archive)).completed, false);
  assert.equal(checks, 2);
  const heldAgain = store.prepareArchiveRestore(owner);
  assert.ok(heldAgain);
  assert.equal(heldAgain.authority, beforeLoss.authority);
  assert.notEqual(heldAgain.stamp, reopened.stamp);
  report.staleRestoreRefusedDespiteUnchangedDurableAuthority = true;
  attestation = (authority) => authority === beforeLoss.authority;
  assert.deepEqual(await archives.restore(archive), { completed: true, goals: 1, readings: 1 });
  assert.deepEqual(await archives.restore(archive), { completed: true, goals: 0, readings: 0 });
  assert.equal(command().maintenancePaused, true);
  assert.equal(store.setHold(false), false);
  assert.equal(await store.releaseColdHold(owner, attestation), true);
  assert.equal(command().maintenancePaused, true);
  assert.equal((await archives.tick()).completed, true);
  assert.deepEqual(command().state.readings, [valid]);
  assert.equal(command().state.goal?.grams, "311.997");
  store.setHold(true);
  command({
    action: "disable",
    feature: "readings",
    revision: command().state.readingsChoice.revision,
  });
  assert.equal((await archives.restore(archive)).completed, false);
  const afterWithdrawal = store.prepareArchiveRestore(owner);
  assert.ok(afterWithdrawal);
  assert.notEqual(afterWithdrawal.authority, beforeLoss.authority);
  attestation = (authority) => authority === afterWithdrawal.authority;
  assert.deepEqual(await archives.restore(archive), { completed: true, goals: 0, readings: 0 });
  assert.ok(store.holdErasure(owner));
  assert.equal((await archives.restore(archive)).completed, false);
  report.recoveryRespectedCurrentControl = true;
  report.phase = "complete";
  report.completed = true;
} catch (error) {
  report.completed = false;
  report.errorKind = error instanceof Error ? error.name : "unknown";
  if (error instanceof Error)
    report.checkLine = Number(
      /check-isolated-native-archive\.ts:(\d+)/.exec(error.stack ?? "")?.[1] ?? 0,
    );
} finally {
  report.cleaned = await cleanup().then(
    () => true,
    () => false,
  );
  console.log(JSON.stringify(report));
  if (!report.completed || !report.cleaned) process.exitCode = 1;
}
