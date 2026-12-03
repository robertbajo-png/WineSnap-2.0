import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { lstat, mkdir, readFile, readdir, realpath, rmdir, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createWindowsJournalArchive } from "../src/features/private-journal/windows-archive.server";
import { createWindowsJournalErasure } from "../src/features/private-journal/windows-erasure.server";
import { createWindowsJournalRuntime } from "../src/features/private-journal/windows-runtime.server";
import {
  openWindowsJournalStore,
  type WindowsJournalStore,
} from "../src/features/private-journal/windows-store.server";
import { isolatedPlanningBackend } from "./lib/isolated-planning-backend.mjs";
import { openDev11Loopback } from "./lib/owned-dev11-loopback.mjs";
import { verifyPrivateJournalBrowser } from "./lib/private-journal-browser.mjs";
import { openPrivateJournalExportFixture } from "./lib/private-journal-export-fixture.mjs";

assert.equal(process.platform, "win32");
const browser = process.argv[2] === "--browser";
assert.equal(process.argv.length, browser ? 3 : 2);
const report: Record<string, unknown> = {
  synthetic: true,
  installedAppTouched: false,
  productionTouched: false,
  hostedTestTouched: false,
  phase: "boot",
};
const backend = isolatedPlanningBackend(report, {
  meals: true,
  privateJournal: true,
  journalRuntime: true,
});
const sql = backend.journalFixtureSql;
const archiveFree = new URL("../config/owned-windows/dev11-native-erasure.sql", import.meta.url);
const pwsh = join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
);
const vault = fileURLToPath(new URL("./lib/owned-private-journal-vault.ps1", import.meta.url));
const archiveWorker = fileURLToPath(
  new URL("./run-owned-native-journal-archive.ps1", import.meta.url),
);
const requestedOut = resolve("dist");
await mkdir(requestedOut, { recursive: true });
const out = await realpath(requestedOut);
assert.equal(out.toLowerCase(), requestedOut.toLowerCase());
assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(out));
const directory = join(out, "native-store-fixture-" + randomUUID());
const keyRoot = join(directory, "key");
const archiveRoot = join(directory, "vault");
const installation = randomUUID();
const pageOrigin = "http://127.0.0.1:5291";
const proof = randomBytes(32).toString("hex");
const fixtureBuildKey = "sb_publishable_runtime_check_not_a_real_key";
let store: WindowsJournalStore | undefined;
let relay: ReturnType<typeof createServer> | undefined;
let bridge: Awaited<ReturnType<typeof openDev11Loopback>> | undefined;
let exports: Awaited<ReturnType<typeof openPrivateJournalExportFixture>> | undefined;
let fixtureCreated = false;

function native(command: string, target: string, isDirectory = false) {
  const output = execFileSync(
    pwsh,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `
    $ErrorActionPreference='Stop'; . $env:FIXTURE_LIB; ${command}
  `,
    ],
    {
      windowsHide: true,
      timeout: 15_000,
      maxBuffer: 4096,
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([name]) =>
            /^(systemroot|windir|temp|tmp|userprofile|localappdata|onedrive\w*)$/i.test(name),
          ),
        ),
        FIXTURE_LIB: vault,
        FIXTURE_DIR: directory,
        FIXTURE_KEY: keyRoot,
        FIXTURE_ARCHIVE: archiveRoot,
        FIXTURE_ID: installation,
        FIXTURE_PATH: target,
        FIXTURE_IS_DIR: isDirectory ? "yes" : "no",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  return output;
}

function open(owner: string, initialize: boolean) {
  const output = native(
    `
    if (-not [Console]::IsOutputRedirected) { throw 'Private fixture pipe required' }
    $vault=Open-OwnedJournalVault $env:FIXTURE_KEY $env:FIXTURE_ID
    try { [Console]::Write([Convert]::ToBase64String($vault.Key)) } finally { Close-OwnedJournalVault $vault }
  `,
    keyRoot,
  );
  const key = Buffer.from(output.toString("ascii"), "base64");
  output.fill(0);
  try {
    return openWindowsJournalStore({
      directory,
      owner,
      installation,
      key,
      initialize,
      verifyPath(path, folder) {
        assert.equal(folder ? path : dirname(path), directory);
        native(
          "$null=Assert-OwnedJournalPrivate $env:FIXTURE_PATH ($env:FIXTURE_IS_DIR -eq 'yes')",
          path,
          folder,
        );
      },
    });
  } finally {
    key.fill(0);
  }
}

async function login(account: { email: string; password: string; id: string }) {
  const reply = await backend.request("auth", "/token?grant_type=password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  assert.equal(reply.status, 200);
  const data = await reply.json();
  assert.equal(data.user.id, account.id);
  assert.match(data.access_token, /^eyJ[a-zA-Z0-9._-]+$/);
  return data.access_token as string;
}

async function stop(server: ReturnType<typeof createServer> | undefined) {
  if (!server?.listening) return;
  const stopped = once(server, "close");
  server.close();
  server.closeAllConnections();
  await stopped;
}

async function cleanFixture() {
  if (!fixtureCreated) return;
  assert.equal(dirname(await realpath(directory)).toLowerCase(), out.toLowerCase());
  for (const name of await readdir(directory)) {
    if (name === "key" || name === "vault") continue;
    assert.match(name, /^journal-native\.sqlite(?:-wal|-shm|-journal)?$/);
    const path = join(directory, name);
    assert.ok((await lstat(path)).isFile());
    await unlink(path);
  }
  for (const root of [keyRoot, archiveRoot]) {
    assert.equal((await realpath(root)).toLowerCase(), root.toLowerCase());
    const archives = join(root, "archives");
    assert.equal((await realpath(archives)).toLowerCase(), archives.toLowerCase());
    for (const name of await readdir(archives)) {
      assert.equal(root, archiveRoot);
      assert.match(name, /^journal-\d{8}-\d{9}\.wsj$/);
      const path = join(archives, name);
      assert.ok((await lstat(path)).isFile());
      await unlink(path);
    }
    await rmdir(archives);
    for (const name of await readdir(root)) {
      assert.ok(["anchor.dpapi", "operation.lock"].includes(name));
      await unlink(join(root, name));
    }
    await rmdir(root);
  }
  await rmdir(directory);
}

try {
  await backend.boot();
  assert.equal(report.isolatedMigrationsApplied, 42);
  const owner = await backend.createAccount("owner");
  const peer = await backend.createAccount("peer");
  const fixtureRun = /^planning-owner-([a-f0-9]{16})@example\.test$/.exec(owner.email)?.[1];
  assert.ok(fixtureRun);
  const token = await login(owner);
  const peerToken = await login(peer);
  report.phase = "erasure_guards";
  await sql(await readFile(archiveFree, "utf8"));
  await sql(
    `INSERT INTO winesnap_native_erasure.binding (owner) VALUES ('${owner.id}'); NOTIFY pgrst, 'reload schema';`,
  );
  await assert.rejects(sql(`SELECT public.request_account_erasure('${owner.id}');`));
  await assert.rejects(sql(`DELETE FROM auth.users WHERE id='${owner.id}';`));
  await assert.rejects(sql(`UPDATE auth.users SET deleted_at=now() WHERE id='${owner.id}';`));
  assert.equal(
    await sql(`SELECT count(*) FROM public.privacy_erasure_receipts WHERE user_id='${owner.id}';`),
    "0",
  );

  relay = createServer((req, res) => {
    void (async () => {
      const auth = req.url === "/auth/v1/user";
      if (
        (!auth && req.url !== "/rest/v1/rpc/windows_journal_account_active") ||
        req.method !== "GET" ||
        typeof req.headers.authorization !== "string" ||
        req.headers["content-length"] ||
        req.headers["transfer-encoding"]
      )
        return res.writeHead(404).end();
      const response = await backend.request(
        auth ? "auth" : "rest",
        auth ? "/user" : "/rpc/windows_journal_account_active",
        { headers: { authorization: req.headers.authorization, apikey: backend.anon } },
      );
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
  const address = relay.address();
  assert.ok(address && typeof address !== "string");
  const authOrigin = `http://127.0.0.1:${address.port}`;

  report.phase = "private_native_storage";
  native("$null=New-OwnedJournalDirectory $env:FIXTURE_DIR", directory);
  fixtureCreated = true;
  native(
    `
    Initialize-OwnedJournalVault $env:FIXTURE_KEY $env:FIXTURE_ID
    Initialize-OwnedJournalVault $env:FIXTURE_ARCHIVE $env:FIXTURE_ID -Native
  `,
    directory,
  );
  store = open(owner.id, true);
  const archive = createWindowsJournalArchive({
    powershell: pwsh,
    worker: archiveWorker,
    vaultRoot: archiveRoot,
    installation,
    owner: owner.id,
    currentStore: () => store,
    verifyCurrentControl: () => false,
  });
  const tick = async () => assert.equal((await archive.tick()).healthPublished, true);
  const isolated = {
    enabled: true,
    fixtureBuildKey,
    fixtureRun,
    authOrigin,
    anonKey: backend.anon,
    proof,
    store,
  };
  const dormant = createWindowsJournalRuntime({ ...isolated, enabled: false });
  assert.equal((await dormant()).status, 404);
  const runtime = createWindowsJournalRuntime(isolated);
  exports = await openPrivateJournalExportFixture(out);
  let revokeOnWrite = false;
  bridge = await openDev11Loopback({
    proof,
    localHandler: runtime,
    pageOrigin,
    port: 0,
    writeExport: (bytes, options) =>
      exports!.write(bytes, {
        ...options,
        async confirm() {
          if (revokeOnWrite) store!.setHold(true);
          return options.confirm();
        },
      }),
  });
  const bridgeAddress = bridge.address();
  assert.ok(bridgeAddress && typeof bridgeAddress !== "string");
  const call = (path: "journal" | "export", account: string, body: object) =>
    fetch(`http://127.0.0.1:${bridgeAddress.port}/api/dev11/${path}`, {
      method: "POST",
      headers: {
        Origin: pageOrigin,
        Authorization: `Bearer ${account}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(42_000),
    });
  report.phase = "live_fixture_identity";
  let initial: Response | undefined;
  for (let attempt = 0; attempt < 8; attempt++) {
    initial = await call("journal", token, { action: "read" });
    if (initial.ok) break;
    await initial.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  assert.equal(initial?.status, 200);
  assert.equal((await initial!.json()).maintenancePaused, true);
  assert.equal((await call("journal", peerToken, { action: "read" })).status, 401);
  store.setHold(false);
  await tick();
  const read = await call("journal", token, { action: "read" });
  assert.equal(read.status, 200);
  const { state: defaults } = await read.json();
  assert.equal(defaults.readingsChoice.enabled, false);
  const enable = await call("journal", token, {
    action: "enable",
    feature: "readings",
    notice: 1,
    revision: defaults.readingsChoice.revision,
  });
  assert.equal(enable.status, 200);
  const { state: enabled } = await enable.json();
  const reading = {
    method: "breath",
    unit: "ppm",
    value: "421.013",
    at: new Date(Date.now() - 10_000).toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
  const saved = await call("journal", token, {
    action: "addReading",
    revision: enabled.readingsChoice.revision,
    reading,
  });
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).state.readings[0].reading, reading);
  await tick();
  assert.equal((await readdir(join(archiveRoot, "archives"))).length, 1);
  report.archiveWithLiveFixturePassed = true;
  const input = {
    action: "export",
    goalRevision: enabled.goalChoice.revision,
    readingsRevision: enabled.readingsChoice.revision,
  };
  const copied = await call("export", token, input);
  assert.equal(copied.status, 200);
  const receipt = await copied.json();
  assert.deepEqual(Object.keys(receipt), ["file"]);
  assert.deepEqual((await exports.read(receipt.file)).readings[0].reading, reading);
  revokeOnWrite = true;
  assert.equal((await call("export", token, input)).status, 409);
  await exports.read(receipt.file);
  report.localAuthAndProtectedExportPassed = true;

  if (browser) {
    report.phase = "native_browser";
    const before = store.command(owner.id, { action: "read" });
    assert.ok(before.status === 200 && before.maintenancePaused);
    assert.equal(
      store.command(owner.id, {
        action: "disable",
        feature: "readings",
        revision: before.state.readingsChoice.revision,
      }).status,
      200,
    );
    store.setHold(false);
    await tick();
    await verifyPrivateJournalBrowser({
      backend,
      owner,
      peer,
      handler: runtime,
      proof,
      report,
      maintenance: {
        hold: async () => store!.setHold(true),
        release: async () => store!.setHold(false),
        tick,
      },
    });
    assert.equal(report.isolatedBrowserPassed, true);
  }

  report.phase = "durable_erasure_retry";
  const erase = createWindowsJournalErasure({
    store,
    async queue(actor, operation) {
      assert.equal(actor, owner.id);
      assert.match(operation, /^[a-f0-9-]{36}$/);
      return (
        (await sql(`SELECT winesnap_native_erasure.queue('${owner.id}', '${operation}');`)) === "t"
      );
    },
    async acknowledgePurge(actor, operation) {
      assert.equal(actor, owner.id);
      assert.match(operation, /^[a-f0-9-]{36}$/);
      await assert.rejects(sql(`DELETE FROM auth.users WHERE id='${owner.id}';`));
      return (
        (await sql(
          `SELECT winesnap_native_erasure.purge_confirmed('${owner.id}', '${operation}');`,
        )) === "t"
      );
    },
  });
  assert.deepEqual(await erase(owner.id), { queued: true, readyForAuthDeletion: true });
  assert.equal((await call("journal", token, { action: "read" })).status, 401);
  await sql(`DELETE FROM auth.users WHERE id='${owner.id}';`);
  assert.equal(await sql(`SELECT count(*) FROM auth.users WHERE id='${owner.id}';`), "0");
  assert.equal(await sql(`SELECT count(*) FROM auth.users WHERE id='${peer.id}';`), "1");
  store.close();
  store = open(owner.id, false);
  assert.equal(store.command(owner.id, { action: "read" }).status, 403);
  report.erasureAndRestartPassed = true;
  report.phase = "complete";
  report.completed = true;
} catch (error) {
  report.completed = false;
  report.errorKind = error instanceof Error ? error.name : "unknown";
  if (
    browser &&
    error instanceof Error &&
    typeof report.phase === "string" &&
    report.phase.startsWith("browser_") &&
    /^(locator\.|page\.|Timeout)/.test(error.message)
  ) {
    report.browserFailure = error.message.split(/\r?\n/, 1)[0].slice(0, 200);
  }
} finally {
  let clean = true;
  for (const cleanup of [
    () => stop(bridge),
    () => stop(relay),
    () => store?.close(),
    () => exports?.close(),
    cleanFixture,
  ]) {
    try {
      await cleanup();
    } catch {
      clean = false;
    }
  }
  report.nativeFixtureCleaned = clean;
  report.disposableBackendCleaned = await backend.close().catch(() => false);
  console.log(JSON.stringify(report));
  if (!report.completed || !report.disposableBackendCleaned || !clean) process.exitCode = 1;
}
