import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { lstat, readFile, readdir, realpath, rmdir, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { isolatedPlanningBackend } from "./lib/isolated-planning-backend.mjs";
import {
  assertOrdinaryJournalFree,
  ordinaryJournalExclusions,
} from "./lib/owned-dev11-archive.mjs";
import {
  journalDeliveryLabel,
  journalExportPriorWebImage,
} from "./lib/owned-private-journal-delivery.mjs";
import { nativeJournalUnboundQuery } from "./lib/owned-native-journal-dormant.mjs";

assert.equal(process.platform, "win32");
const [revision, digest, mode] = process.argv.slice(2);
const verifyRecovery = mode === "--verify-packaged-recovery";
const verifyEmptyRestart = mode === "--verify-packaged-empty-restart";
const verifyLifetime = mode === "--verify-packaged-lifetime";
const verifyDiagnostics = mode === "--verify-packaged-diagnostics";
const verifyWitness =
  mode === "--verify-packaged-witness" ||
  verifyRecovery ||
  verifyEmptyRestart ||
  verifyLifetime ||
  verifyDiagnostics;
const verifyColdRelease = mode === "--verify-cold-release" || verifyWitness;
const verifyAdmission = mode === "--verify-host-admission" || verifyColdRelease;
assert.ok(
  (process.argv.length === 4 || (process.argv.length === 5 && verifyAdmission)) &&
    /^[a-f0-9]{40}$/.test(revision) &&
    /^[a-f0-9]{64}$/.test(digest),
);
const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const out = await realpath(join(root, "dist"));
assert.equal(out.toLowerCase(), join(root, "dist").toLowerCase());
assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(out));
const bundle = join(out, "dev11-native-host-package-" + revision);
const id = randomUUID().replaceAll("-", "");
const fixture = join(out, "dev11-native-host-fixture-" + id);
const clone = join(out, "dev11-native-host-probe-" + id);
const diagnosticClone = join(out, "dev11-native-host-diagnostics-probe-" + id);
const diagnosticFlag = "diagnostics-unverified.test";
const witnessPathFor = (control) => join(out, basename(control).replace("-fixture-", "-witness-"));
const witnessFixture = witnessPathFor(fixture);
const ps = join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
);
const launcher = join(root, "scripts", "run-owned-native-journal-host.ps1");
const lib = join(root, "scripts", "lib", "owned-private-journal-vault.ps1");
const node = await realpath(process.execPath);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const nodeDigest = sha(await readFile(node));
const powershellDigest = sha(await readFile(ps));
const installation = randomUUID();
const origin = "http://127.0.0.1:5291";
const report = {
  synthetic: true,
  phase: "verify_package",
  installed: false,
  productionTouched: false,
  hostedTestTouched: false,
};
const backend = isolatedPlanningBackend(report, {
  meals: true,
  mealPhotos: true,
  privateJournal: true,
  journalRuntime: true,
});
const sql = backend.journalFixtureSql;
let relay, host;

const psEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(appdata|localappdata|onedrive|onedriveconsumer|onedrivecommercial|systemroot|temp|tmp|userprofile|windir)$/i.test(
      key,
    ),
  ),
);
function native(code, path, extra = {}) {
  execFileSync(
    ps,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$ErrorActionPreference='Stop'; . $env:WSJ_LIB; " + code,
    ],
    {
      env: { ...psEnv, WSJ_LIB: lib, WSJ_PATH: path, WSJ_INSTALLATION: installation, ...extra },
      cwd: root,
      windowsHide: true,
      timeout: 15_000,
      stdio: "ignore",
    },
  );
}
const argumentsFor = (path, manifestDigest = digest) => [
  "-NoProfile",
  "-NonInteractive",
  "-File",
  launcher,
  "-Bundle",
  path,
  "-Revision",
  revision,
  "-ManifestSha256",
  manifestDigest,
];
const verify = (path) =>
  JSON.parse(
    execFileSync(ps, argumentsFor(path), {
      cwd: root,
      timeout: 30_000,
      windowsHide: true,
      env: psEnv,
      stdio: ["ignore", "pipe", "ignore"],
    }),
  );

function launch(
  options,
  {
    selectedPowerShellDigest = powershellDigest,
    dotnetDiagnostics = "0",
    packagePath = bundle,
    manifestDigest = digest,
    fixtureRoot = fixture,
    witnessRoot = verifyWitness ? witnessPathFor(fixtureRoot) : null,
  } = {},
) {
  const child = spawn(
    ps,
    [
      ...argumentsFor(packagePath, manifestDigest),
      "-FixtureRoot",
      fixtureRoot,
      ...(witnessRoot ? ["-FixtureWitnessRoot", witnessRoot] : []),
      "-NodePath",
      node,
      "-NodeSha256",
      nodeDigest,
      "-PowerShellSha256",
      selectedPowerShellDigest,
    ],
    {
      cwd: root,
      windowsHide: true,
      env: {
        ...psEnv,
        DOTNET_EnableDiagnostics: dotnetDiagnostics,
        POWERSHELL_TELEMETRY_OPTOUT: "1",
        // The PowerShell launcher must discard this before starting the pinned Node host.
        NODE_OPTIONS: "--report-uncaught-exception",
      },
      stdio: ["pipe", "pipe", "ignore"],
    },
  );
  let terminal;
  const exited = new Promise((resolve) =>
    child.once("close", (code) => {
      terminal = { code };
      resolve(code);
    }),
  );
  child.on("error", () => {});
  child.stdin.on("error", () => {});
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const frames = [];
  let invalid = false;
  lines.on("line", (line) => {
    try {
      if (line.length > 4096 || frames.length >= 100) throw new Error("Unbounded fixture report");
      frames.push(JSON.parse(line));
    } catch {
      invalid = true;
      child.stdin.end();
    }
  });
  child.stdin.write(JSON.stringify(options) + "\n");
  const next = async (test, { fresh = false } = {}) => {
    if (fresh) frames.length = 0;
    for (let count = 0; count < 400; count++) {
      const index = frames.findIndex(test);
      if (index >= 0) return frames.splice(0, index + 1).at(-1);
      assert.ok(!invalid && !terminal, "Native fixture stopped unexpectedly");
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    throw new Error("Expected scheduled fixture report timed out");
  };
  const send = (action) => child.stdin.write(JSON.stringify({ action }) + "\n");
  const waitForExit = async () => {
    const timer = setTimeout(() => child.kill(), 40_000);
    try {
      return await exited;
    } finally {
      clearTimeout(timer);
      lines.close();
    }
  };
  const close = () => {
    if (!terminal) child.stdin.end('{"action":"stop"}\n');
    return waitForExit();
  };
  return {
    next,
    send,
    close,
    waitForExit,
    async stopLauncherOnly() {
      assert.equal(child.exitCode, null);
      assert.equal(child.signalCode, null);
      assert.ok(child.kill("SIGKILL"));
      assert.notEqual(await waitForExit(), 0);
    },
    reported: (event) => frames.some((item) => item.event === event),
  };
}

function addExpiredFixtureArchive(archiveVault, owner) {
  assert.match(owner, /^[a-f0-9-]{36}$/);
  native(
    `
    $old=[DateTimeOffset]::UtcNow.AddDays(-8)
    $vault=Open-OwnedJournalVault $env:WSJ_PATH $env:WSJ_INSTALLATION -Native
    $bytes=$null
    try {
      $snapshot=@{version=1; format='owned-windows-native'; installation=$env:WSJ_INSTALLATION
        owner=$env:WSJ_OWNER; capturedAt=$old.UtcDateTime.ToString('o'); state=@{goal=$null; readings=@()}}
      $bytes=[Text.Encoding]::UTF8.GetBytes(($snapshot | ConvertTo-Json -Compress -Depth 6))
      $name=Get-OwnedJournalArchiveName ($old.ToUnixTimeMilliseconds())
      Write-OwnedJournalCipher (Join-Path $vault.Archives $name) (Protect-OwnedJournalBytes $vault $bytes)
    } finally {
      if ($bytes) { [Array]::Clear($bytes,0,$bytes.Length) }
      Close-OwnedJournalVault $vault
    }
  `,
    archiveVault,
    { WSJ_OWNER: owner },
  );
}

async function signIn(account) {
  const response = await backend.request("auth", "/token?grant_type=password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.user.id, account.id);
  return result.access_token;
}
function call(port, endpoint, token, body) {
  return fetch(`http://127.0.0.1:${port}/api/dev11/${endpoint}`, {
    method: "POST",
    headers: {
      Origin: origin,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Connection: "close",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(35_000),
  });
}
async function cleanup(path, allowed, base = path) {
  const info = await lstat(path).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!info) return;
  assert.ok(info.isDirectory());
  assert.equal((await realpath(path)).toLowerCase(), path.toLowerCase());
  for (const name of await readdir(path)) {
    const item = join(path, name);
    const relativePath = relative(base, item).replaceAll("\\", "/");
    const itemInfo = await lstat(item);
    assert.ok(allowed(relativePath, itemInfo.isDirectory()));
    if (itemInfo.isDirectory()) await cleanup(item, allowed, base);
    else {
      assert.ok(itemInfo.isFile());
      await unlink(item);
    }
  }
  await rmdir(path);
}

const packageFiles = [
  "manifest.json",
  "host.mjs",
  "journal-wer.node",
  "dev11-native-erasure.sql",
  "run-owned-native-journal-archive.ps1",
  "lib/owned-native-journal-copy-scope.ps1",
  "lib/owned-native-journal-wer.ps1",
  "lib/owned-private-journal-vault.ps1",
];

const hostGuardDirectories = ["store", "key", "key/archives", "vault", "vault/archives", "exports"];

function cleanupWitnessFixture(control, otherFiles = []) {
  return cleanup(witnessPathFor(control), (path, folder) =>
    folder
      ? path === "control" || path === "key"
      : otherFiles.includes(path) ||
        /^(session\.lock|control\/journal-witness\.sqlite(?:-wal|-shm|-journal)?|key\/(?:witness-key\.dpapi|pending-[a-f0-9]{32}\.sealed))$/.test(
          path,
        ),
  );
}

function prepareHostGuardControl(control) {
  native(
    `$null=New-OwnedJournalDirectory $env:WSJ_PATH
    foreach ($name in @(${hostGuardDirectories.map((name) => `'${name}'`).join(",")})) {
      $null=New-OwnedJournalDirectory (Join-Path $env:WSJ_PATH $name)
    }`,
    control,
  );
  if (verifyWitness)
    native(
      "$null=New-OwnedJournalDirectory $env:WSJ_PATH\n$null=New-OwnedJournalDirectory (Join-Path $env:WSJ_PATH 'control')\n$null=New-OwnedJournalDirectory (Join-Path $env:WSJ_PATH 'key')",
      witnessPathFor(control),
    );
}

async function cleanupHostGuardControl(control, files) {
  await cleanup(control, (path, isDir) =>
    isDir ? hostGuardDirectories.includes(path) : files.includes(path),
  );
  if (verifyWitness) await cleanupWitnessFixture(control, files);
}

function assertGuardLaunchRejected(control, manifest, extraEnv = {}) {
  assert.throws(
    () =>
      execFileSync(
        ps,
        [
          ...argumentsFor(clone, sha(manifest)),
          "-FixtureRoot",
          control,
          ...(verifyWitness ? ["-FixtureWitnessRoot", witnessPathFor(control)] : []),
          "-NodePath",
          node,
          "-NodeSha256",
          nodeDigest,
          "-PowerShellSha256",
          powershellDigest,
        ],
        {
          cwd: root,
          timeout: 25_000,
          windowsHide: true,
          env: {
            ...psEnv,
            DOTNET_EnableDiagnostics: "0",
            POWERSHELL_TELEMETRY_OPTOUT: "1",
            ...extraEnv,
          },
          input: "synthetic input that must not be forwarded\n",
          stdio: ["pipe", "ignore", "ignore"],
        },
      ),
    { status: 1 },
  );
}

async function assertWerReadbackBeforePrivateInput() {
  const control = join(out, "dev11-native-host-fixture-" + randomUUID().replaceAll("-", ""));
  const manifest = JSON.parse(await readFile(join(bundle, "manifest.json"), "utf8"));
  const script = [
    'import { writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    "const root = process.env.WINESNAP_NATIVE_HOST_FIXTURE_ROOT;",
    'writeFileSync(join(root, "wer-ready-seen"), "synthetic");',
    'process.stdout.write("winesnap-native-wer-ready-v1\\n");',
    'for await (const chunk of process.stdin) if (chunk.length) writeFileSync(join(root, "wer-input-seen"), "synthetic");',
  ].join("\n");
  const item = manifest.files.find(({ path }) => path === "host.mjs");
  assert.ok(item);
  item.sha256 = sha(script);
  const serialized = JSON.stringify(manifest);
  try {
    prepareHostGuardControl(control);
    await writeFile(join(clone, "host.mjs"), script);
    await writeFile(join(clone, "manifest.json"), serialized);
    assertGuardLaunchRejected(control, serialized);
    assert.equal(await readFile(join(control, "wer-ready-seen"), "utf8"), "synthetic");
    await assert.rejects(() => lstat(join(control, "wer-input-seen")), { code: "ENOENT" });
  } finally {
    for (const file of ["host.mjs", "manifest.json"])
      await writeFile(join(clone, file), await readFile(join(bundle, file)));
    await cleanupHostGuardControl(control, ["session.lock", "wer-ready-seen", "wer-input-seen"]);
  }
}

async function assertCopyScopeBeforeSession() {
  const control = join(out, "dev11-native-host-fixture-" + randomUUID().replaceAll("-", ""));
  const file = "lib/owned-native-journal-copy-scope.ps1";
  const original = await readFile(join(bundle, file), "utf8");
  const script =
    original +
    `
function Get-NativeCloudFilesEvidence([string]$Path) {
  if ($Path -ieq (Join-Path $env:WINESNAP_FIXTURE_SYNC_ROOT 'key')) {
    [IO.File]::WriteAllText(
      (Join-Path ([IO.Path]::GetDirectoryName($Path)) 'copy-check-reached'),
      $env:WINESNAP_FIXTURE_SYNC_CLASS)
    return $env:WINESNAP_FIXTURE_SYNC_CLASS
  }
  return 'outside_registered_root'
}
`;
  const manifest = JSON.parse(await readFile(join(bundle, "manifest.json"), "utf8"));
  const item = manifest.files.find(({ path }) => path === file);
  assert.ok(item);
  item.sha256 = sha(script);
  const serialized = JSON.stringify(manifest);
  try {
    prepareHostGuardControl(control);
    await writeFile(join(clone, file), script);
    await writeFile(join(clone, "manifest.json"), serialized);
    const destinations = verifyWitness ? [control, witnessPathFor(control)] : [control];
    for (const destination of destinations) {
      for (const scope of ["inside_registered_root", "unknown"]) {
        assertGuardLaunchRejected(control, serialized, {
          WINESNAP_FIXTURE_SYNC_CLASS: scope,
          WINESNAP_FIXTURE_SYNC_ROOT: destination,
        });
        assert.equal(await readFile(join(destination, "copy-check-reached"), "utf8"), scope);
        for (const root of destinations)
          await assert.rejects(() => lstat(join(root, "session.lock")), { code: "ENOENT" });
        assert.deepEqual(await readdir(join(control, "store")), []);
      }
    }
    if (verifyWitness) report.unverifiedWitnessCopyScopeRefusedBeforeSession = true;
  } finally {
    await writeFile(join(clone, file), original);
    await writeFile(join(clone, "manifest.json"), await readFile(join(bundle, "manifest.json")));
    await cleanupHostGuardControl(control, ["copy-check-reached"]);
  }
}

async function assertLocalDumpScopeBeforeSession() {
  const control = join(out, "dev11-native-host-fixture-" + randomUUID().replaceAll("-", ""));
  const file = "lib/owned-native-journal-wer.ps1";
  const original = await readFile(join(bundle, file), "utf8");
  const script =
    original +
    `
function Get-NativeJournalLocalDumpView([bool]$Use64BitView, [string[]]$Images) {
  if ($Images.Count -ne 2 -or $Images -cnotcontains 'pwsh.exe' -or $Images -cnotcontains 'node.exe') {
    throw 'Expected both process images in the synthetic LocalDumps fixture.'
  }
  $evidence = @{machine='readable_empty'; perImage=@{'pwsh.exe'='absent';'node.exe'='absent'}}
  $mode = $env:WINESNAP_FIXTURE_DUMP_CLASS
  if (($mode -ceq 'image32' -and -not $Use64BitView) -or ($mode -cne 'image32' -and $Use64BitView)) {
    [IO.File]::WriteAllText((Join-Path $env:WINESNAP_FIXTURE_DUMP_ROOT 'dump-check-reached'), $mode)
    switch -CaseSensitive ($mode) {
      'image32' { $evidence.perImage['node.exe'] = 'readable_empty' }
      'configured64' { $evidence.machine = 'values_present' }
      'unknown64' { $evidence.machine = 'unknown' }
      default { throw 'Unexpected synthetic LocalDumps case.' }
    }
  }
  return $evidence
}
`;
  const manifest = JSON.parse(await readFile(join(bundle, "manifest.json"), "utf8"));
  const item = manifest.files.find(({ path }) => path === file);
  assert.ok(item);
  item.sha256 = sha(script);
  const serialized = JSON.stringify(manifest);
  try {
    prepareHostGuardControl(control);
    await writeFile(join(clone, file), script);
    await writeFile(join(clone, "manifest.json"), serialized);
    for (const mode of ["image32", "configured64", "unknown64"]) {
      assertGuardLaunchRejected(control, serialized, {
        WINESNAP_FIXTURE_DUMP_CLASS: mode,
        WINESNAP_FIXTURE_DUMP_ROOT: control,
      });
      assert.equal(await readFile(join(control, "dump-check-reached"), "utf8"), mode);
      await assert.rejects(() => lstat(join(control, "session.lock")), { code: "ENOENT" });
      assert.deepEqual(await readdir(join(control, "store")), []);
    }
  } finally {
    await writeFile(join(clone, file), original);
    await writeFile(join(clone, "manifest.json"), await readFile(join(bundle, "manifest.json")));
    await cleanupHostGuardControl(control, ["dump-check-reached"]);
  }
}

function fixtureProcessAlive(pid) {
  assert.ok(Number.isInteger(pid) && pid > 0);
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}

async function waitForFixtureTreeExit(pids, timeoutMs) {
  const end = performance.now() + timeoutMs;
  while (pids.some(fixtureProcessAlive)) {
    assert.ok(performance.now() < end, "Disposable worker survived launcher exit");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function assertJobStopsUncooperativeFixtureTree() {
  const control = join(out, "dev11-native-host-fixture-" + randomUUID().replaceAll("-", ""));
  const manifest = JSON.parse(await readFile(join(bundle, "manifest.json"), "utf8"));
  // Neither process can handle pipe EOF while this bounded synthetic wait runs.
  const script = String.raw`
    import { spawn } from "node:child_process";
    import { once } from "node:events";
    import { createRequire } from "node:module";
    import { createInterface } from "node:readline";
    createRequire(import.meta.url)("./journal-wer.node");
    const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
    const input = lines[Symbol.asyncIterator]();
    process.stdout.write("winesnap-native-wer-ready-v1\n");
    if ((await input.next()).value !== '{"probe":"launcher-loss"}') throw new Error("fixture only");
    lines.close();
    const worker = spawn(process.execPath, ["--eval",
      "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,24000)"],
      { windowsHide: true, stdio: "ignore" });
    await once(worker, "spawn");
    worker.unref();
    await new Promise((resolve) => process.stdout.write(JSON.stringify({ event: "blocked",
      host: process.pid, worker: worker.pid, at: Date.now() }) + "\n", resolve));
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,24000);
    process.stdin.destroy();
  `;
  manifest.files.find(({ path }) => path === "host.mjs").sha256 = sha(script);
  const serialized = JSON.stringify(manifest);
  let probe;
  let pids = [];
  try {
    prepareHostGuardControl(control);
    await writeFile(join(clone, "host.mjs"), script);
    await writeFile(join(clone, "manifest.json"), serialized);
    probe = launch(
      { probe: "launcher-loss" },
      { packagePath: clone, manifestDigest: sha(serialized), fixtureRoot: control },
    );
    const blocked = await probe.next((frame) => frame.event === "blocked");
    pids = [blocked.host, blocked.worker];
    assert.ok(Number.isInteger(blocked.at) && Math.abs(Date.now() - blocked.at) < 3000);
    assert.notEqual(pids[0], pids[1]);
    assert.ok(pids.every(fixtureProcessAlive));
    await Promise.all([probe.stopLauncherOnly(), waitForFixtureTreeExit(pids, 5000)]);
    assert.deepEqual(await readdir(join(control, "store")), []);
    assert.deepEqual(await readdir(join(witnessPathFor(control), "key")), []);
  } finally {
    await probe?.close();
    await waitForFixtureTreeExit(pids, 25_000);
    for (const file of ["host.mjs", "manifest.json"])
      await writeFile(join(clone, file), await readFile(join(bundle, file)));
    await cleanupHostGuardControl(control, ["session.lock"]);
  }
}

async function prepareDiagnosticDriftClone() {
  const manifest = JSON.parse(await readFile(join(bundle, "manifest.json"), "utf8"));
  const original = await readFile(join(bundle, "host.mjs"), "utf8");
  const point = "nativeScope.verifyProcessScope() === true";
  assert.equal(original.split(point).length, 2);
  // Keep the actual addon and change only the readback result in the disposable clone.
  const simulated =
    'import { existsSync as dev11FixtureDiagnosticFlag } from "node:fs";\n' +
    original.replace(
      point,
      `(${point} && !dev11FixtureDiagnosticFlag(process.env.WINESNAP_NATIVE_HOST_FIXTURE_ROOT + "/${diagnosticFlag}"))`,
    );
  manifest.files.find(({ path }) => path === "host.mjs").sha256 = sha(simulated);
  const serialized = JSON.stringify(manifest);
  native("$null=New-OwnedJournalDirectory $env:WSJ_PATH", diagnosticClone);
  native("$null=New-OwnedJournalDirectory $env:WSJ_PATH", join(diagnosticClone, "lib"));
  for (const file of packageFiles) {
    const bytes =
      file === "manifest.json"
        ? serialized
        : file === "host.mjs"
          ? simulated
          : await readFile(join(bundle, file));
    await writeFile(join(diagnosticClone, file), bytes, { flag: "wx" });
  }
  return { packagePath: diagnosticClone, manifestDigest: sha(serialized) };
}

async function rehearse() {
  assert.equal(verify(bundle).verified, true);
  const packageVersion = JSON.parse(await readFile(join(bundle, "manifest.json"), "utf8")).version;
  assert.equal(packageVersion === 6, verifyWitness);
  const source = new Map([
    ["dev11-native-erasure.sql", "config/owned-windows/dev11-native-erasure.sql"],
    ["lib/owned-private-journal-vault.ps1", "scripts/lib/owned-private-journal-vault.ps1"],
    ["lib/owned-native-journal-wer.ps1", "scripts/lib/owned-native-journal-wer.ps1"],
    ["lib/owned-native-journal-copy-scope.ps1", "scripts/lib/owned-native-journal-copy-scope.ps1"],
    ["run-owned-native-journal-archive.ps1", "scripts/run-owned-native-journal-archive.ps1"],
  ]);
  const gitSource = (path) =>
    execFileSync("git.exe", ["cat-file", "blob", `${revision}:${path}`], {
      cwd: root,
      timeout: 12_000,
      windowsHide: true,
    });
  for (const [file, path] of source)
    assert.equal(sha(await readFile(join(bundle, file))), sha(gitSource(path)));
  if (verifyLifetime) {
    for (const path of [
      "scripts/run-owned-native-journal-host.ps1",
      "scripts/lib/owned-windows-runtime.ps1",
    ])
      assert.equal(
        sha((await readFile(join(root, path), "utf8")).replaceAll("\r\n", "\n")),
        sha(gitSource(path).toString().replaceAll("\r\n", "\n")),
      );
    report.rehearsedExactCheckoutLauncherAndJobSource = true;
  }
  native("$null=New-OwnedJournalDirectory $env:WSJ_PATH", clone);
  native("$null=New-OwnedJournalDirectory $env:WSJ_PATH", join(clone, "lib"));
  for (const name of packageFiles)
    await writeFile(join(clone, name), await readFile(join(bundle, name)), { flag: "wx" });
  assert.equal(verify(clone).verified, true);
  await writeFile(join(clone, "host.mjs"), "// synthetic tampering\n");
  assert.throws(() => verify(clone), { status: 1 });
  await writeFile(join(clone, "host.mjs"), await readFile(join(bundle, "host.mjs")));
  await writeFile(join(clone, "journal-wer.node"), "synthetic tampering");
  assert.throws(() => verify(clone), { status: 1 });
  await writeFile(
    join(clone, "journal-wer.node"),
    await readFile(join(bundle, "journal-wer.node")),
  );
  report.nativeWerBinaryTamperingRefused = true;
  await assertWerReadbackBeforePrivateInput();
  report.unrestrictedNativeHostRefusedBeforeFrame = true;
  if (verifyLifetime) {
    report.phase = "verify_job_against_uncooperative_worker_tree";
    console.log("DEV11 " + report.phase);
    await assertJobStopsUncooperativeFixtureTree();
    report.launcherLossStoppedUncooperativeHostAndWorker = true;
  }
  await assertCopyScopeBeforeSession();
  report.unverifiedCloudCopyScopeRefusedBeforeSession = true;
  await assertLocalDumpScopeBeforeSession();
  report.configuredOrUnknownLocalDumpsRefusedBeforeSession = true;
  await writeFile(join(clone, "extra.txt"), "fixture", { flag: "wx" });
  assert.throws(() => verify(clone), { status: 1 });
  await unlink(join(clone, "extra.txt"));
  native(
    `
    $item=Get-Item -LiteralPath $env:WSJ_PATH
    $acl=Get-Acl -LiteralPath $env:WSJ_PATH
    $rule=[Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-5-32-545'),'Read','Allow')
    $acl.AddAccessRule($rule); [IO.FileSystemAclExtensions]::SetAccessControl($item,$acl)
  `,
    join(clone, "lib"),
  );
  assert.throws(() => verify(clone), { status: 1 });
  report.packageBytesAndTamperRejection = true;

  report.phase = "boot_disposable_backend";
  await backend.boot();
  assert.equal(report.isolatedMigrationsApplied, 42);
  const owner = await backend.createAccount("owner");
  const peer = await backend.createAccount("peer");
  const run = /^planning-owner-([a-f0-9]{16})@example\.test$/.exec(owner.email)?.[1];
  assert.ok(run);
  const token = await signIn(owner);
  const other = await signIn(peer);
  const schema = await readFile(join(bundle, "dev11-native-erasure.sql"), "utf8");
  await sql(schema);
  await sql(
    `INSERT INTO winesnap_native_erasure.binding (owner,installation) VALUES ('${owner.id}','${installation}'); NOTIFY pgrst, 'reload schema';`,
  );
  report.phase = "ordinary_backup_scope";
  await backend.checkJournalArchive([], (list) => {
    assert.match(list, / TABLE DATA winesnap_native_erasure binding /);
    assert.throws(() => assertOrdinaryJournalFree(list), /Private journal is not permitted/);
  });
  await backend.checkJournalArchive(ordinaryJournalExclusions, assertOrdinaryJournalFree);
  report.ordinaryDumpExcludesNativeJournalBinding = true;
  report.phase = "prepare_dormant_rollback";
  const baseline = backend.journalDeliveryFixture(journalExportPriorWebImage);
  const priorWeb = await baseline.startWeb(journalExportPriorWebImage, journalDeliveryLabel);
  assert.equal((await baseline.readWeb()).Image, journalExportPriorWebImage);
  const services = await baseline.services();
  const scopedAccess = ["windows_journal_session_access", "windows_journal_access"].find((name) =>
    schema.includes(`CREATE FUNCTION public.${name}(`),
  );
  const accessPath = scopedAccess
    ? `/rpc/${scopedAccess}?_installation=${installation}`
    : "/rpc/windows_journal_account_active";
  let accessesBeforeDiagnosticFault = 0;
  const flagPath = join(fixture, diagnosticFlag);
  relay = createServer((req, res) => {
    void (async () => {
      const auth = req.url === "/auth/v1/user";
      if (
        (!auth && req.url !== "/rest/v1" + accessPath) ||
        req.method !== "GET" ||
        typeof req.headers.authorization !== "string" ||
        req.headers["content-length"] ||
        req.headers["transfer-encoding"]
      )
        return res.writeHead(404).end();
      const response = await backend.request(auth ? "auth" : "rest", auth ? "/user" : accessPath, {
        headers: { authorization: req.headers.authorization, apikey: backend.anon },
      });
      if (
        verifyDiagnostics &&
        !auth &&
        response.ok &&
        accessesBeforeDiagnosticFault > 0 &&
        req.headers.authorization === `Bearer ${token}` &&
        --accessesBeforeDiagnosticFault === 0
      )
        await writeFile(flagPath, "synthetic diagnostic scope failure", { flag: "wx" });
      res.writeHead(response.status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(Buffer.from(await response.arrayBuffer()));
    })().catch(() => {
      if (!res.headersSent) res.writeHead(503);
      res.end();
    });
  });
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");
  native(
    `
    $null=New-OwnedJournalDirectory $env:WSJ_PATH
    $null=New-OwnedJournalDirectory (Join-Path $env:WSJ_PATH 'store')
    $null=New-OwnedJournalDirectory (Join-Path $env:WSJ_PATH 'exports')
    Initialize-OwnedJournalVault (Join-Path $env:WSJ_PATH 'key') $env:WSJ_INSTALLATION
    Initialize-OwnedJournalVault (Join-Path $env:WSJ_PATH 'vault') $env:WSJ_INSTALLATION -Native
  `,
    fixture,
  );
  const options = {
    protocol: "winesnap-native-host-fixture-v1",
    owner: owner.id,
    installation,
    fixtureRun: run,
    pin: backend.journalJobPin(installation),
    anonKey: backend.anon,
    authOrigin: `http://127.0.0.1:${relay.address().port}`,
    intervalMs: verifyWitness ? 30_000 : 15_000,
    initialize: true,
  };
  if (verifyWitness) {
    native(
      `
      $null=New-OwnedJournalDirectory $env:WSJ_PATH
      $null=New-OwnedJournalDirectory (Join-Path $env:WSJ_PATH 'control')
      Initialize-OwnedJournalWitnessKey (Join-Path $env:WSJ_PATH 'key') $env:WSJ_INSTALLATION $env:WSJ_OWNER
      `,
      witnessFixture,
      { WSJ_OWNER: owner.id },
    );
    report.phase = "require_exact_packaged_witness";
    for (const witnessRoot of [null, fixture]) {
      const refused = launch(options, { witnessRoot });
      assert.equal(await refused.close(), 1);
      assert.equal(refused.reported("ready"), false);
      assert.deepEqual(await readdir(join(fixture, "store")), []);
      assert.deepEqual(await readdir(join(witnessFixture, "control")), []);
    }
    report.missingOrUnpairedWitnessRefusedBeforeStoreOpened = true;
  }
  report.phase = "runtime_pins_and_diagnostics";
  for (const restrictions of [
    { selectedPowerShellDigest: "0".repeat(64) },
    { dotnetDiagnostics: "1" },
  ]) {
    const refused = launch(options, restrictions);
    assert.equal(await refused.close(), 1);
    assert.ok(!(await readdir(fixture)).includes("session.lock"));
    assert.deepEqual(await readdir(join(fixture, "store")), []);
    if (verifyWitness)
      await assert.rejects(() => lstat(join(witnessFixture, "session.lock")), { code: "ENOENT" });
  }
  report.wrongPowerShellOrDiagnosticsRefusedBeforeOpeningStore = true;
  if (verifyWitness) {
    report.phase = "refuse_wrong_purpose_witness_key";
    const keyFile = join(witnessFixture, "key", "witness-key.dpapi");
    const rightKey = await readFile(keyFile);
    const wrongKey = await readFile(join(fixture, "key", "anchor.dpapi"));
    try {
      await writeFile(keyFile, wrongKey);
      const refused = launch(options);
      assert.equal(await refused.close(), 1);
      assert.equal(refused.reported("ready"), false);
      assert.deepEqual(await readdir(join(fixture, "store")), []);
      assert.deepEqual(await readdir(join(witnessFixture, "control")), []);
    } finally {
      await writeFile(keyFile, rightKey);
      rightKey.fill(0);
      wrongKey.fill(0);
    }
    report.ordinaryDpapiKeyCannotUnlockWitness = true;
  }
  if (verifyAdmission) {
    report.phase = "verify_owner_before_store_initialization";
    const refusedBeforeStore = async () => {
      assert.equal(await launch(options).close(), 1);
      assert.deepEqual(await readdir(join(fixture, "store")), []);
      if (verifyWitness) assert.deepEqual(await readdir(join(witnessFixture, "control")), []);
      // The launcher leaves the lock file in place, but the next launch must acquire the handle.
      const lock = await lstat(join(fixture, "session.lock"));
      assert.ok(lock.isFile() && lock.size === 0);
    };
    // Keep the correct SQL binding, but present only user-writable metadata.
    await sql(`UPDATE auth.users
      SET raw_app_meta_data=raw_app_meta_data - 'winesnap_dev11_fixture',
        raw_user_meta_data=pg_catalog.jsonb_build_object('winesnap_dev11_fixture','${run}')
      WHERE id='${owner.id}';`);
    try {
      await refusedBeforeStore();
      report.userMarkedOwnerRefusedBeforeStoreOpened = true;
    } finally {
      await sql(`UPDATE auth.users
        SET raw_app_meta_data=raw_app_meta_data || pg_catalog.jsonb_build_object('winesnap_dev11_fixture','${run}'),
          raw_user_meta_data=raw_user_meta_data - 'winesnap_dev11_fixture'
        WHERE id='${owner.id}';`);
    }
    report.phase = "refuse_initialization_during_pending_erasure";
    await sql(`INSERT INTO winesnap_native_erasure.pending(owner,operation)
      VALUES ('${owner.id}','${randomUUID()}');`);
    try {
      await refusedBeforeStore();
      report.partialErasureFenceRefusedBeforeStoreOpened = true;
      await sql(`INSERT INTO public.privacy_erasure_receipts(user_id) VALUES ('${owner.id}');`);
      await refusedBeforeStore();
      report.pendingErasureRefusedFreshStore = true;
    } finally {
      await sql(`DELETE FROM public.privacy_erasure_receipts WHERE user_id='${owner.id}';
        DELETE FROM winesnap_native_erasure.pending WHERE owner='${owner.id}';`);
    }
  }
  report.phase = "scheduled_archive";
  if (scopedAccess) {
    const wrongOwner = launch({ ...options, owner: peer.id });
    assert.equal(await wrongOwner.close(), 1);
    assert.deepEqual(await readdir(join(fixture, "store")), []);
    report.unboundOwnerRefusedBeforeStoreOpened = true;
  }
  host = launch(options);
  let { port } = await host.next((message) => message.event === "ready");
  report.nativeHostStartedWithRestrictedLaunch = true;
  const checkedMaintenance = ({ fresh = false } = {}) =>
    host.next((message) => message.event === "maintenance" && message.healthPublished, { fresh });
  await checkedMaintenance();
  const alreadyRunning = launch({ ...options, initialize: false });
  assert.equal(await alreadyRunning.close(), 1);
  report.duplicateHostRefused = true;
  const read = () => call(port, "journal", token, { action: "read" });
  report.phase = "read_initial_held_journal";
  const held = await read();
  assert.equal(held.status, 200);
  assert.equal((await held.json()).maintenancePaused, true);
  assert.equal((await call(port, "journal", other, { action: "read" })).status, 401);
  host.send("fixture-release");
  await host.next((m) => m.event === "fixture-release");
  report.phase = "read_before_fresh_maintenance";
  const heldAfterRelease = await read();
  assert.equal(heldAfterRelease.status, 200);
  assert.equal((await heldAfterRelease.json()).maintenancePaused, true);
  await checkedMaintenance();
  report.phase = "enable_after_fresh_maintenance";
  const fresh = await read();
  assert.equal(fresh.status, 200);
  const { state: before } = await fresh.json();
  const enableStarted = Date.now();
  const enabled = await call(port, "journal", token, {
    action: "enable",
    feature: "readings",
    revision: before.readingsChoice.revision,
    notice: 1,
  });
  if (verifyWitness) report.witnessedEnableMs = Date.now() - enableStarted;
  assert.equal(enabled.status, 200);
  const { state } = await enabled.json();
  // The recurring fixture tick holds reads and writes until its checked archive step completes.
  await checkedMaintenance({ fresh: true });
  report.phase = "write_witnessed_reading";
  const reading = {
    method: "breath",
    unit: "ppm",
    value: "922.913",
    at: new Date(Date.now() - 15000).toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
  const added = await call(port, "journal", token, {
    action: "addReading",
    revision: state.readingsChoice.revision,
    reading,
  });
  assert.equal(added.status, 200);
  if (verifyLifetime) {
    report.phase = "terminate_only_disposable_launcher_with_active_journal";
    console.log("DEV11 " + report.phase);
    const fixtureReadings = (value) => value.state.readings.map((item) => item.reading);
    assert.deepEqual(fixtureReadings(await added.json()), [reading]);
    await host.stopLauncherOnly();
    host = undefined;
    await assert.rejects(
      () => read(),
      (error) => error.cause?.code === "ECONNREFUSED",
    );
    report.launcherLossClosedActiveFixtureListener = true;
    report.phase = "verify_held_reopen_after_launcher_loss";
    console.log("DEV11 " + report.phase);
    host = launch({ ...options, initialize: false });
    ({ port } = await host.next((message) => message.event === "ready"));
    await checkedMaintenance();
    const paused = await read();
    assert.equal(paused.status, 200);
    const hidden = await paused.json();
    assert.equal(hidden.maintenancePaused, true);
    assert.deepEqual(fixtureReadings(hidden), []);
    const blockedExport = await call(port, "export", token, {
      action: "export",
      goalRevision: hidden.state.goalChoice.revision,
      readingsRevision: hidden.state.readingsChoice.revision,
    });
    assert.equal(blockedExport.status, 403);
    assert.equal(await blockedExport.text(), "");
    host.send("fixture-resume");
    await host.next((message) => message.event === "fixture-resume");
    const beforeTick = await read();
    assert.equal(beforeTick.status, 200);
    assert.equal((await beforeTick.json()).maintenancePaused, true);
    await checkedMaintenance();
    const recovered = await read();
    assert.equal(recovered.status, 200);
    assert.deepEqual(fixtureReadings(await recovered.json()), [reading]);
    assert.equal(await host.close(), 0);
    host = undefined;
    report.launcherLossReopenedHeldUntilWitnessAndFreshTick = true;
    return;
  }
  report.phase = "archive_and_export_witnessed_reading";
  await host.next((m) => m.event === "maintenance" && m.archiveWritten);
  const names = await readdir(join(fixture, "vault", "archives"));
  assert.equal(names.length, 1);
  assert.equal(
    (await readFile(join(fixture, "vault", "archives", names[0]))).includes(reading.value),
    false,
  );
  const exported = await call(port, "export", token, {
    action: "export",
    goalRevision: state.goalChoice.revision,
    readingsRevision: state.readingsChoice.revision,
  });
  assert.equal(exported.status, 200);
  const receipt = await exported.json();
  assert.match(receipt.file, /^winesnap-journal-\d{8}-\d{6}-[a-f0-9]{32}\.json$/);
  assert.deepEqual(
    JSON.parse(await readFile(join(fixture, "exports", receipt.file))).readings.map(
      (item) => item.reading,
    ),
    [reading],
  );
  report.pinnedHostScheduledArchiveAndExport = true;

  if (verifyDiagnostics) {
    report.phase = "reopen_with_simulated_diagnostic_observer";
    console.log("DEV11 " + report.phase);
    assert.equal(await host.close(), 0);
    host = undefined;
    const observer = await prepareDiagnosticDriftClone();
    host = launch({ ...options, initialize: false }, observer);
    ({ port } = await host.next((message) => message.event === "ready"));
    await checkedMaintenance();
    host.send("fixture-resume");
    await host.next((message) => message.event === "fixture-resume");
    await checkedMaintenance();
    const ready = await read();
    assert.equal(ready.status, 200);
    const { state: current } = await ready.json();
    assert.deepEqual(
      current.readings.map((item) => item.reading),
      [reading],
    );

    report.phase = "lose_diagnostic_verification_before_prepared_export_is_released";
    console.log("DEV11 " + report.phase);
    const exports = await readdir(join(fixture, "exports"));
    const request = {
      action: "export",
      goalRevision: current.goalChoice.revision,
      readingsRevision: current.readingsChoice.revision,
    };
    accessesBeforeDiagnosticFault = 2;
    try {
      const blocked = await call(port, "export", token, request);
      assert.equal(blocked.status, 409);
      assert.equal(await blocked.text(), "");
      assert.equal(accessesBeforeDiagnosticFault, 0);
      assert.ok((await lstat(flagPath)).isFile());
      assert.deepEqual(await readdir(join(fixture, "exports")), exports);
    } finally {
      accessesBeforeDiagnosticFault = 0;
      await unlink(flagPath).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    report.preparedExportRefusedAfterDiagnosticReadbackLoss = true;
    const deniedRead = await read();
    const deniedExport = await call(port, "export", token, request);
    for (const denied of [deniedRead, deniedExport]) {
      assert.equal(denied.status, 503);
      assert.equal(await denied.text(), "");
    }
    assert.deepEqual(await readdir(join(fixture, "exports")), exports);
    assert.equal(await host.close(), 1);
    report.sameProcessRemainedClosedAfterDiagnosticScopeReturned = true;

    report.phase = "reopen_verified_host_with_journal_still_held";
    console.log("DEV11 " + report.phase);
    host = launch({ ...options, initialize: false });
    ({ port } = await host.next((message) => message.event === "ready"));
    await checkedMaintenance();
    const reopened = await read();
    assert.equal(reopened.status, 200);
    const held = await reopened.json();
    assert.equal(held.maintenancePaused, true);
    assert.deepEqual(held.state.readings, []);
    assert.equal(await host.close(), 0);
    host = undefined;
    report.verifiedReopenAfterDiagnosticScopeLossRemainedHeld = true;
    return;
  }

  async function restoreFromArchive(archive, expected, overrides = {}) {
    const recovery = launch({
      ...options,
      initialize: false,
      ...overrides,
      restoreFixtureArchive: archive,
    });
    try {
      assert.equal(await recovery.waitForExit(), expected ? 0 : 1);
      assert.equal(recovery.reported("ready"), false);
      assert.equal(recovery.reported("maintenance"), false);
      if (expected) {
        assert.deepEqual(await recovery.next((m) => m.event === "fixture-restored"), {
          event: "fixture-restored",
          ...expected,
        });
      } else assert.equal(recovery.reported("fixture-restored"), false);
    } finally {
      await recovery.close();
    }
  }

  async function loseTestContent() {
    const localFile = join(fixture, "store", "journal-native.sqlite");
    assert.equal((await realpath(localFile)).toLowerCase(), localFile.toLowerCase());
    assert.deepEqual(await readdir(dirname(localFile)), [basename(localFile)]);
    const local = new DatabaseSync(localFile);
    try {
      assert.equal(local.prepare("DELETE FROM journal WHERE slot='content'").run().changes, 1);
      assert.deepEqual(
        local
          .prepare("SELECT slot FROM journal")
          .all()
          .map(({ slot }) => slot),
        ["control"],
      );
    } finally {
      local.close();
    }
  }

  if (verifyEmptyRestart) {
    report.phase = "packaged_sweep_while_held_content_is_missing";
    console.log("DEV11 " + report.phase);
    assert.equal(await host.close(), 0);
    host = undefined;
    const archiveVault = join(fixture, "vault");
    addExpiredFixtureArchive(archiveVault, owner.id);
    assert.equal((await readdir(join(archiveVault, "archives"))).length, 2);
    await loseTestContent();
    host = launch({ ...options, initialize: false });
    ({ port } = await host.next((message) => message.event === "ready"));
    const expiry = await host.next((message) => message.event === "maintenance");
    assert.equal(expiry.healthPublished, false);
    assert.equal(expiry.archiveWritten, false);
    assert.deepEqual(await readdir(join(archiveVault, "archives")), names);
    report.packagedExpiredArchiveRemovedWithoutJournalHealth = true;

    report.phase = "packaged_authorized_withdrawal_and_empty_restart";
    console.log("DEV11 " + report.phase);
    const denied = await call(port, "journal", other, { action: "read" });
    assert.equal(denied.status, 401);
    assert.equal(await denied.text(), "");
    const held = await read();
    assert.equal(held.status, 200);
    const redacted = await held.json();
    assert.equal(redacted.maintenancePaused, true);
    assert.equal(redacted.state.readingsChoice.enabled, true);
    assert.deepEqual(redacted.state.readings, []);
    const withdrawn = await call(port, "journal", token, {
      action: "disable",
      feature: "readings",
      revision: redacted.state.readingsChoice.revision,
    });
    assert.equal(withdrawn.status, 200);
    const afterWithdrawal = await withdrawn.json();
    assert.equal(afterWithdrawal.maintenancePaused, true);
    assert.equal(afterWithdrawal.state.goalChoice.enabled, false);
    assert.equal(afterWithdrawal.state.readingsChoice.enabled, false);
    assert.deepEqual(afterWithdrawal.state.readings, []);
    const blockedExport = await call(port, "export", token, {
      action: "export",
      goalRevision: afterWithdrawal.state.goalChoice.revision,
      readingsRevision: afterWithdrawal.state.readingsChoice.revision,
    });
    assert.equal(blockedExport.status, 403);
    assert.equal(await blockedExport.text(), "");
    assert.deepEqual(await readdir(join(fixture, "exports")), [receipt.file]);
    host.send("fixture-resume");
    await host.next((message) => message.event === "fixture-resume");
    await checkedMaintenance();
    const restarted = await read();
    assert.equal(restarted.status, 200);
    const blank = await restarted.json();
    assert.equal(blank.maintenancePaused, undefined);
    assert.equal(blank.state.goalChoice.enabled, false);
    assert.equal(blank.state.readingsChoice.enabled, false);
    assert.notEqual(
      blank.state.readingsChoice.revision,
      afterWithdrawal.state.readingsChoice.revision,
    );
    assert.deepEqual(blank.state.readings, []);
    const optedIn = await call(port, "journal", token, {
      action: "enable",
      feature: "readings",
      revision: blank.state.readingsChoice.revision,
      notice: 1,
    });
    assert.equal(optedIn.status, 200);
    assert.equal((await optedIn.json()).state.readingsChoice.enabled, true);
    assert.equal(await host.close(), 0);
    host = undefined;
    await restoreFromArchive(names[0], { goals: 0, readings: 0 });
    report.packagedOwnerRestartedEmptyWithoutRevivingEarlierBackup = true;
    return;
  }

  if (scopedAccess === "windows_journal_session_access") {
    report.phase = "pinned_host_session_termination";
    const departing = await signIn(owner);
    const { session_id: session } = JSON.parse(
      Buffer.from(departing.split(".")[1], "base64url").toString("utf8"),
    );
    assert.match(session, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    const admitted = await call(port, "journal", departing, { action: "read" });
    assert.equal(admitted.status, 200);
    await admitted.body?.cancel();
    await backend.checkJournalArchive(ordinaryJournalExclusions, async (list, ordinary) => {
      assertOrdinaryJournalFree(list);
      const ended = await backend.request("auth", "/logout?scope=local", {
        method: "POST",
        headers: { authorization: `Bearer ${departing}`, apikey: backend.anon },
      });
      assert.ok(ended.ok);
      await ended.body?.cancel();
      const denied = await call(port, "journal", departing, { action: "read" });
      assert.equal(denied.status, 401);
      assert.equal(await denied.text(), "");
      assert.equal(
        await sql(`SELECT EXISTS (SELECT 1 FROM auth.sessions WHERE id = '${session}');`),
        "f",
      );
      report.pinnedHostRejectedTerminatedSession = true;

      report.phase = "restore_snapshot_from_before_session_termination";
      await baseline.verifyOlderOrdinarySnapshot(ordinary, async (restored) => {
        const claims = JSON.stringify({
          sub: owner.id,
          role: "authenticated",
          session_id: session,
        });
        assert.match(owner.id, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
        assert.equal(
          await restored(`SELECT EXISTS (SELECT 1 FROM auth.sessions WHERE id = '${session}' AND user_id = '${owner.id}')
            AND to_regnamespace('winesnap_native_erasure') IS NULL
            AND to_regnamespace('winesnap_dev11_control') IS NULL
            AND to_regnamespace('winesnap_dev11_data') IS NULL;`),
          "t",
        );
        assert.equal(await restored("SELECT count(*) FROM winesnap_local.migrations;"), "42");
        assert.equal(
          await restored(`BEGIN READ ONLY;
            SET LOCAL ROLE authenticated;
            DO $$ BEGIN PERFORM set_config('request.jwt.claims', '${claims}', true); END $$;
            SELECT public.windows_journal_session_access('${installation}');
            ROLLBACK;`),
          "unavailable",
        );
        assert.equal(await restored(nativeJournalUnboundQuery), "f");
        assert.equal(await restored(`SELECT public.privacy_account_active('${owner.id}');`), "t");
      });
      report.restoredEarlierAuthSessionCouldNotOpenNativeJournal = true;
      report.restoredPartialFenceNotMistakenForEmptyInstallation = true;
    });
    // The slow restore can overlap a maintenance cycle. Only retry this side-effect-free read.
    const readUnchanged = async () => {
      await checkedMaintenance({ fresh: true });
      const response = await read();
      if (response.status === 409) {
        assert.equal(await response.text(), "");
        return;
      }
      assert.equal(response.status, 200);
      const result = await response.json();
      if (result.maintenancePaused === true) {
        assert.deepEqual(result.state.readings, []);
        return;
      }
      return result.state.readings.map((item) => item.reading);
    };
    const unchanged = (await readUnchanged()) ?? (await readUnchanged());
    assert.deepEqual(unchanged, [reading]);
  }

  if (verifyColdRelease) {
    report.phase = "reopened_host_refuses_unsigned_release";
    assert.equal(await host.close(), 0);
    if (verifyRecovery) {
      report.phase = "refuse_invalid_one_shot_restore";
      await restoreFromArchive("../" + names[0]);
      await restoreFromArchive(names[0], undefined, { owner: peer.id });
      await restoreFromArchive(names[0], undefined, { initialize: true });
      report.packagedRestoreRefusedTraversalPeerAndInitialization = true;
      report.phase = "recover_missing_fixture_content_from_sealed_archive";
      await loseTestContent();
      await restoreFromArchive(names[0], { goals: 0, readings: 1 });
      report.packagedRestoreRecoveredOnlyFixtureContentWithoutService = true;
      report.phase = "reopened_host_refuses_unsigned_release";
    }
    const reopen = async () => {
      host = launch({ ...options, initialize: false });
      ({ port } = await host.next((m) => m.event === "ready"));
    };
    await reopen();
    await checkedMaintenance();
    const response = await read();
    assert.equal(response.status, 200);
    const { maintenancePaused, state: cold } = await response.json();
    assert.equal(maintenancePaused, true);
    assert.deepEqual(cold.readings, []);
    const blockedExport = await call(port, "export", token, {
      action: "export",
      goalRevision: cold.goalChoice.revision,
      readingsRevision: cold.readingsChoice.revision,
    });
    assert.equal(blockedExport.status, 403);
    assert.equal(await blockedExport.text(), "");
    host.send("fixture-release");
    assert.equal(await host.close(), 1);
    assert.equal(host.reported("fixture-release"), false);
    report.reopenedHostRefusedReleaseWithoutIndependentControl = true;
    await reopen();
    if (verifyWitness) {
      report.phase = "verified_witness_release";
      host.send("fixture-resume");
      await host.next((m) => m.event === "fixture-resume");
      const release = await read();
      assert.equal(release.status, 200);
      assert.equal((await release.json()).maintenancePaused, true);
      await checkedMaintenance();
      const verified = await read();
      assert.equal(verified.status, 200);
      const { state: current } = await verified.json();
      assert.deepEqual(
        current.readings.map((item) => item.reading),
        [reading],
      );
      report.reopenedHostRequiredWitnessAndFreshMaintenance = true;

      report.phase = "replay_before_witnessed_withdrawal";
      const file = join(fixture, "store", "journal-native.sqlite");
      const checkpoint = async () => {
        assert.deepEqual(await readdir(dirname(file)), ["journal-native.sqlite"]);
        return readFile(file);
      };
      assert.equal(await host.close(), 0);
      const earlier = await checkpoint();
      let withdrawn;
      try {
        await reopen();
        await checkedMaintenance();
        const withdrawal = await call(port, "journal", token, {
          action: "disable",
          feature: "readings",
          revision: current.readingsChoice.revision,
        });
        assert.equal(withdrawal.status, 200);
        const { state: off } = await withdrawal.json();
        assert.equal(off.readingsChoice.enabled, false);
        assert.deepEqual(off.readings, []);
        assert.equal(await host.close(), 0);
        withdrawn = await checkpoint();
        const witnessFile = join(witnessFixture, "control", "journal-witness.sqlite");
        const beforeReplay = sha(await readFile(witnessFile));
        await writeFile(file, earlier);
        const refused = launch({ ...options, initialize: false });
        assert.equal(await refused.close(), 1);
        assert.equal(refused.reported("ready"), false);
        if (verifyRecovery) {
          await restoreFromArchive(names[0]);
          report.packagedRestoreRefusedReplayedControl = true;
        }
        assert.equal(sha(await readFile(witnessFile)), beforeReplay);
        report.olderJournalRefusedWithoutModifyingWitness = true;
        report.phase = "reopen_current_witnessed_withdrawal";
        await writeFile(file, withdrawn);
        if (verifyRecovery) {
          await restoreFromArchive(names[0], { goals: 0, readings: 0 });
          report.packagedRestoreDidNotResurrectWithdrawnReading = true;
        }
        await reopen();
        await checkedMaintenance();
        const response = await read();
        assert.equal(response.status, 200);
        const { maintenancePaused: paused, state: stillOff } = await response.json();
        assert.equal(paused, true);
        assert.equal(stillOff.readingsChoice.enabled, false);
        assert.deepEqual(stillOff.readings, []);
        report.witnessedWithdrawalSurvivedOlderJournalReplay = true;
      } finally {
        earlier.fill(0);
        withdrawn?.fill(0);
      }
      report.phase = "witness_scope_loss_while_open";
      const setWitnessInheritance = (inherit) =>
        native(
          `
          $item = Get-Item -LiteralPath (Assert-OwnedJournalPrivate $env:WSJ_PATH $true) -Force
          $acl = Get-Acl -LiteralPath $item.FullName
          $system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
          $inheritable = [Security.AccessControl.FileSystemAccessRule]::new($system, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
          $direct = [Security.AccessControl.FileSystemAccessRule]::new($system, 'FullControl', 'Allow')
          ${inherit ? "$acl.RemoveAccessRuleSpecific($direct); $acl.AddAccessRule($inheritable)" : "$acl.RemoveAccessRuleSpecific($inheritable); $acl.AddAccessRule($direct)"}
          [IO.FileSystemAclExtensions]::SetAccessControl($item, $acl)
          `,
          join(witnessFixture, "control"),
        );
      try {
        setWitnessInheritance(false);
        const denied = await read();
        assert.equal(denied.status, 503);
        assert.equal(await denied.text(), "");
      } finally {
        setWitnessInheritance(true);
      }
      assert.equal((await read()).status, 503);
      assert.equal(await host.close(), 0);
      await reopen();
      await checkedMaintenance();
      const reverified = await read();
      assert.equal(reverified.status, 200);
      assert.equal((await reverified.json()).maintenancePaused, true);
      report.lateWitnessScopeLossRefusedUntilVerifiedReopen = true;
    }
  }

  report.phase = "rollback_pending_erasure";
  const fn = "winesnap_native_erasure.purge_confirmed(uuid,uuid,uuid)";
  await sql(`ALTER FUNCTION ${fn} RENAME TO fixture_purge_unavailable;`);
  const pending = await call(port, "account-erasure", token, {
    action: "delete_account",
    confirm: "delete_account",
  });
  assert.equal(pending.status, 202);
  assert.deepEqual(await pending.json(), { complete: false, queued: true });
  await host.next((m) => m.event === "maintenance" && m.erasureQueued && !m.erasureReady);
  const claim = () => sql(`SELECT public.claim_account_erasure('${owner.id}');`);
  assert.equal(await claim(), "f");
  assert.equal(await host.close(), 0);
  host = undefined;
  await assert.rejects(() => read());
  if (verifyRecovery) {
    report.phase = "refuse_archive_restore_for_pending_erasure";
    await restoreFromArchive(names[0]);
    assert.equal(await claim(), "f");
    report.packagedRestoreRefusedPendingErasure = true;
  }
  report.phase = "verify_restarted_dormant_web";
  const rolledBackWeb = await baseline.startWeb(journalExportPriorWebImage, journalDeliveryLabel);
  assert.notEqual(priorWeb, rolledBackWeb);
  const old = await backend.requestWeb("/api/health");
  assert.equal(old.status, 200);
  for (const endpoint of ["journal", "export", "account-erasure"]) {
    assert.equal((await backend.requestWeb("/api/dev11/" + endpoint, "POST")).status, 404);
  }
  assert.equal((await baseline.readWeb()).Image, journalExportPriorWebImage);
  assert.deepEqual(await baseline.services(), services);
  assert.equal(await claim(), "f");
  assert.equal(await sql(`SELECT public.privacy_account_active('${owner.id}');`), "f");
  const saved = await backend.request("rest", "/wines", {
    method: "POST",
    headers: { authorization: "Bearer " + other, "content-type": "application/json" },
    body: JSON.stringify({
      user_id: peer.id,
      wine_name: "Synthetic retained ordinary wine",
      is_public: false,
    }),
  });
  assert.equal(saved.status, 201);
  report.dormantRollbackPreservedFenceAndOrdinaryWrites = true;

  report.phase = "restart_scheduled_retry";
  await sql(
    "ALTER FUNCTION winesnap_native_erasure.fixture_purge_unavailable(uuid,uuid,uuid) RENAME TO purge_confirmed;",
  );
  if (verifyAdmission) {
    report.phase = "refuse_mismatched_local_erasure_operation";
    const expected = await sql(
      `SELECT operation FROM winesnap_native_erasure.pending WHERE owner='${owner.id}';`,
    );
    assert.match(expected, /^[a-f0-9-]{36}$/);
    await sql(`UPDATE winesnap_native_erasure.pending SET operation='${randomUUID()}'
      WHERE owner='${owner.id}';`);
    try {
      assert.equal(await launch({ ...options, initialize: false }).close(), 1);
      assert.equal(await claim(), "f");
      report.mismatchedErasureOperationRefusedBeforeService = true;
    } finally {
      await sql(`UPDATE winesnap_native_erasure.pending SET operation='${expected}'
        WHERE owner='${owner.id}';`);
    }
  }
  host = launch({ ...options, initialize: false });
  const restartedPort = (await host.next((m) => m.event === "ready")).port;
  await host.next((m) => m.event === "maintenance" && m.erasureReady);
  assert.equal(await claim(), "t");
  assert.equal((await call(restartedPort, "journal", token, { action: "read" })).status, 401);
  if (verifyAdmission) {
    const status = await call(restartedPort, "account-erasure", token, {
      action: "check_delete_account",
    });
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), { complete: false, queued: true });
  }
  assert.ok([200, 204].includes((await backend.removeAccount(owner.id)).status));
  assert.equal(await sql(`SELECT count(*) FROM public.wines WHERE user_id='${peer.id}';`), "1");
  assert.deepEqual(await readdir(join(fixture, "vault", "archives")), names);
  assert.equal(await host.close(), 0);
  host = undefined;
  report.scheduledErasureRetryAfterReopen = true;
  if (verifyAdmission) {
    report.phase = "restart_after_fixture_receipt_retired";
    await sql(`UPDATE public.privacy_erasure_receipts SET completed_at=now() - interval '31 days'
      WHERE user_id='${owner.id}'; SELECT public.run_privacy_retention(true);`);
    assert.equal(
      await sql(`SELECT NOT EXISTS(SELECT 1 FROM public.privacy_erasure_receipts WHERE user_id='${owner.id}')
        AND EXISTS(SELECT 1 FROM winesnap_native_erasure.pending WHERE owner='${owner.id}' AND purged);`),
      "t",
    );
    const archiveDir = join(fixture, "vault", "archives");
    addExpiredFixtureArchive(join(fixture, "vault"), owner.id);
    assert.equal((await readdir(archiveDir)).length, names.length + 1);
    host = launch({ ...options, initialize: false });
    const closedAccountPort = (await host.next((m) => m.event === "ready")).port;
    await host.next((m) => m.event === "maintenance" && m.erasureReady);
    assert.equal((await call(closedAccountPort, "journal", token, { action: "read" })).status, 401);
    assert.deepEqual(await readdir(archiveDir), names);
    assert.equal(await host.close(), 0);
    host = undefined;
    report.retiredOwnerExpiredArchiveAfterOrdinaryReceiptAgedOut = true;
  }
}

try {
  await rehearse();
  report.completed = true;
  report.phase = "complete";
} catch (error) {
  report.errorKind = error instanceof Error ? error.name : "unknown";
  if (typeof error?.actual === "number") report.actual = error.actual;
  if (error instanceof Error)
    report.checkLine = Number(
      /check-isolated-native-host\.mjs:(\d+)/.exec(error.stack ?? "")?.[1] ?? 0,
    );
} finally {
  try {
    await host?.close();
    if (relay?.listening) {
      const closed = once(relay, "close");
      relay.close();
      relay.closeAllConnections();
      await closed;
    }
    await cleanup(clone, (name, folder) =>
      folder ? name === "lib" : packageFiles.includes(name) || name === "extra.txt",
    );
    if (verifyDiagnostics)
      await cleanup(diagnosticClone, (name, folder) =>
        folder ? name === "lib" : packageFiles.includes(name),
      );
    await cleanup(fixture, (name, folder) =>
      folder
        ? /^(store|exports|key|vault)(?:\/archives)?$/.test(name)
        : /^(session\.lock|store\/journal-native\.sqlite(?:-wal|-shm|-journal)?|exports\/\.?winesnap-journal-\d{8}-\d{6}-[a-f0-9]{32}\.json(?:\.pending)?|(?:key|vault)\/(?:anchor\.dpapi|operation\.lock|pending-[a-f0-9]{32}\.sealed)|(?:key|vault)\/archives\/(?:journal-\d{8}-\d{9}\.wsj|pending-[a-f0-9]{32}\.sealed))$/.test(
            name,
          ),
    );
    if (verifyWitness) {
      await cleanupWitnessFixture(fixture);
      report.witnessFixtureCleaned = true;
    }
    report.windowsFixturesCleaned = true;
  } catch {
    report.windowsFixturesCleaned = false;
  }
  report.disposableBackendCleaned = await backend.close().catch(() => false);
  console.log(JSON.stringify(report));
  if (!report.completed || !report.windowsFixturesCleaned || !report.disposableBackendCleaned)
    process.exitCode = 1;
}
