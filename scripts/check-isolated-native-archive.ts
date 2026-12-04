import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import {
  copyFile,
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
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { journalDays } from "../src/features/private-journal/domain";
import {
  createWindowsJournalArchive,
  windowsJournalArchiveName,
} from "../src/features/private-journal/windows-archive.server";
import { journalPowerShellEnvironment } from "../src/features/private-journal/windows-diagnostics.server";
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
const wer = fileURLToPath(new URL("./lib/owned-native-journal-wer.ps1", import.meta.url));
const out = resolve("dist");
await mkdir(out, { recursive: true });
assert.equal((await realpath(out)).toLowerCase(), out.toLowerCase());
assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(out));
const directory = join(out, "native-archive-fixture-" + randomUUID());
const archiveRoot = join(directory, "vault");
const keyRoot = join(directory, "store-key");
const archiveDir = join(archiveRoot, "archives");
const filename = join(directory, "journal-native.sqlite");
const scopeRoot = join(directory, "scope-probe");
const scopeLib = join(scopeRoot, "lib");
const scopeWorker = join(scopeRoot, "run-owned-native-journal-archive.ps1");
const scopeReceipt = join(scopeRoot, "recheck.txt");
const installation = randomUUID();
const owner = randomUUID();
const revision = randomUUID();
const binding = { protocol: "winesnap-native-archive-v3", root: archiveRoot, installation };
const pendingArchive = /^pending-[a-f0-9]{32}\.sealed$/;
const probeGoal = { period: "meal", grams: "313.333" };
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

async function prepareArchiveScopeProbe() {
  native("$null=New-OwnedJournalDirectory $env:FIXTURE_PATH", scopeRoot);
  native("$null=New-OwnedJournalDirectory $env:FIXTURE_PATH", scopeLib);
  await copyFile(worker, scopeWorker);
  await copyFile(vault, join(scopeLib, "owned-private-journal-vault.ps1"));
  await copyFile(copyScope, join(scopeLib, "owned-native-journal-copy-scope.ps1"));
  await writeFile(
    join(scopeLib, "owned-native-journal-wer.ps1"),
    (await readFile(wer, "utf8")) +
      `
# This private fixture copy injects an unknown readback at one exact handoff.
$script:ScopeProbeRead = 0
$script:ScopeProbeReceipt = Join-Path (Split-Path -Parent $PSScriptRoot) 'recheck.txt'
$script:OriginalWerRead = (Get-Command Get-NativeJournalWerState -CommandType Function).ScriptBlock
function Get-NativeJournalWerState([Diagnostics.Process]$Process) {
  $callers = (Get-PSCallStack).FunctionName
  if ('Read-NativeJournalFrame' -in $callers) { $script:ScopeProbeRead++ }
  if (($env:FIXTURE_ARCHIVE_SCOPE -ceq 'capture' -and $script:ScopeProbeRead -eq 2) -or
    ($env:FIXTURE_ARCHIVE_SCOPE -ceq 'restore' -and 'Send-NativeJournalFrame' -in $callers)) {
    [IO.File]::WriteAllText($script:ScopeProbeReceipt, $env:FIXTURE_ARCHIVE_SCOPE)
    return 'unknown'
  }
  & $script:OriginalWerRead $Process
}
`,
    { flag: "wx" },
  );
}

function archiveProbeFrame() {
  const bytes = Buffer.from(
    JSON.stringify({
      version: 1,
      format: "owned-windows-native",
      installation,
      owner,
      capturedAt: new Date().toISOString(),
      state: { goal: probeGoal, readings: [] },
    }),
  );
  try {
    return { bytes: bytes.toString("base64") };
  } finally {
    bytes.fill(0);
  }
}

async function archiveScopeProbe(step: "capture" | "restore", archive?: string) {
  assert.equal(archive === undefined, step === "capture");
  const frames = archive
    ? [{ ...binding, action: "read", archive }]
    : [{ ...binding, action: "tick", prunedReadings: 0 }, archiveProbeFrame()];
  const result = await new Promise<{ code: string | number | undefined; text: string }>(
    (resolve) => {
      const child = execFile(
        pwsh,
        ["-NoProfile", "-NonInteractive", "-File", scopeWorker],
        {
          env: { ...journalPowerShellEnvironment(), FIXTURE_ARCHIVE_SCOPE: step },
          timeout: 15_000,
          maxBuffer: 400 * 1024,
          windowsHide: true,
        },
        (error, stdout) => resolve({ code: error?.code ?? 0, text: stdout.trim() }),
      );
      child.stdin?.on("error", () => {});
      child.stdin?.end(frames.map((frame) => JSON.stringify(frame)).join("\n") + "\n");
    },
  );
  assert.equal(result.code, 1);
  assert.ok(result.text === (step === "capture" ? '{"request":"capture"}' : ""));
  assert.equal(await readFile(scopeReceipt, "utf8"), step);
  await removeFile(scopeReceipt);
}

async function interruptArchiveBeforePublication() {
  const child = spawn(pwsh, ["-NoProfile", "-NonInteractive", "-File", worker], {
    cwd: dirname(worker),
    env: journalPowerShellEnvironment(),
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  child.on("error", () => {});
  child.stdin.on("error", () => {});
  const exited = new Promise((resolve) =>
    child.once("close", (code, signal) => resolve({ code, signal })),
  );
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const frames = lines[Symbol.asyncIterator]();
  const receive = async () => {
    const { done, value } = await frames.next();
    assert.ok(!done && typeof value === "string" && value.length <= 4096);
    return JSON.parse(value);
  };
  const send = (frame: object) => child.stdin.write(JSON.stringify(frame) + "\n");
  const stop = setTimeout(() => child.kill("SIGTERM"), 20_000);
  try {
    send({ ...binding, action: "tick", prunedReadings: 0 });
    assert.deepEqual(await receive(), { request: "capture" });
    send(archiveProbeFrame());
    const frame = await receive();
    assert.deepEqual(Object.keys(frame).sort(), ["archive", "pending", "request"]);
    assert.equal(frame.request, "publish");
    assert.match(frame.archive, windowsJournalArchiveName);
    assert.match(frame.pending, pendingArchive);
    // Stop only this disposable worker while it waits for an approval that never comes.
    assert.ok(child.kill("SIGKILL"));
    assert.deepEqual(await exited, { code: null, signal: "SIGKILL" });
    assert.deepEqual(await readdir(archiveDir), [frame.pending]);
    const sealed = await readFile(join(archiveDir, frame.pending));
    assert.ok(sealed.length > 28 && !sealed.includes(probeGoal.grams) && !sealed.includes(owner));
  } finally {
    clearTimeout(stop);
    lines.close();
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await exited;
  }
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
  if ((await readdir(directory)).includes("scope-probe")) {
    assert.equal((await realpath(scopeRoot)).toLowerCase(), scopeRoot.toLowerCase());
    for (const name of await readdir(scopeRoot)) {
      if (name === "lib") {
        assert.equal((await realpath(scopeLib)).toLowerCase(), scopeLib.toLowerCase());
        for (const file of await readdir(scopeLib)) {
          assert.match(
            file,
            /^owned-(private-journal-vault|native-journal-(copy-scope|wer))\.ps1$/,
          );
          await removeFile(join(scopeLib, file));
        }
        await rmdir(scopeLib);
      } else {
        assert.match(name, /^(run-owned-native-journal-archive\.ps1|recheck\.txt)$/);
        await removeFile(join(scopeRoot, name));
      }
    }
    await rmdir(scopeRoot);
  }
  for (const root of [archiveRoot, keyRoot]) {
    assert.equal((await realpath(root)).toLowerCase(), root.toLowerCase());
    const archives = join(root, "archives");
    for (const name of await readdir(archives)) {
      assert.ok(
        windowsJournalArchiveName.test(name) ||
          pendingArchive.test(name) ||
          name === "fixture-invalid.sealed",
      );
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

  report.phase = "retire_interrupted_capture_without_store";
  await interruptArchiveBeforePublication();
  const orphanSweep = await archives.tick();
  assert.ok("pendingRemoved" in orphanSweep && orphanSweep.pendingRemoved === 1);
  assert.equal(orphanSweep.healthPublished, false);
  assert.equal(orphanSweep.archiveWritten, false);
  assert.deepEqual(await readdir(archiveDir), []);
  report.interruptedCaptureRetiredWithoutPublicationOrHealth = true;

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

  report.phase = "withdraw_after_encrypted_archive_staging";
  const optIn = command({
    action: "enable",
    feature: "readings",
    notice: 1,
    revision: command().state.readingsChoice.revision,
  });
  add("911.100", now - 60_000);
  const boundStore = store;
  let withdrawalAtPublish = false;
  const changed: WindowsJournalStore = {
    ...boundStore,
    publishCapture(actor, attempt, snapshot, publish) {
      assert.deepEqual(
        readdirSync(archiveDir).map((name) => pendingArchive.test(name)),
        [true],
      );
      assert.equal(snapshot.state.readings.length, 1);
      const withdrawn = command({
        action: "disable",
        feature: "readings",
        revision: optIn.state.readingsChoice.revision,
      });
      assert.equal(withdrawn.state.readingsChoice.enabled, false);
      withdrawalAtPublish = true;
      return boundStore.publishCapture(actor, attempt, snapshot, publish);
    },
  };
  const racingArchive = createWindowsJournalArchive({
    powershell: pwsh,
    worker,
    vaultRoot: archiveRoot,
    installation,
    owner,
    currentStore: () => changed,
    verifyCurrentControl: () => false,
  });
  const abandoned = await racingArchive.tick();
  assert.equal(withdrawalAtPublish, true);
  assert.equal(abandoned.healthPublished, false);
  assert.deepEqual(await readdir(archiveDir), []);
  now += 6 * 60_000;
  assert.equal((await archives.tick()).completed, true);
  assert.deepEqual(await readdir(archiveDir), []);
  report.withdrawalAfterStagingRefusedArchiveAndCleanedPendingFile = true;

  report.phase = "protected_capture";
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
  report.phase = "diagnostic_loss_before_archive_capture";
  await prepareArchiveScopeProbe();
  await archiveScopeProbe("capture");
  assert.deepEqual(await readdir(archiveDir), []);
  report.diagnosticLossRefusedCapture = true;
  report.phase = "protected_capture";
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
  report.phase = "diagnostic_loss_before_archive_release";
  await archiveScopeProbe("restore", archive);
  assert.deepEqual(await readFile(join(archiveDir, archive)), sealed);
  report.diagnosticLossWithheldRestoreFrame = true;
  report.phase = "protected_capture";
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
