import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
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
import {
  createWindowsAccountErasureHandler,
  createWindowsJournalRuntime,
  createWindowsJournalViewerBinding,
} from "../src/features/private-journal/windows-runtime.server";
import {
  openWindowsJournalStore,
  type WindowsJournalStore,
} from "../src/features/private-journal/windows-store.server";
import { runAccountErasure } from "../supabase/functions/_shared/privacyErasure";
import { createHandler as createPrivacyExport } from "../supabase/functions/privacy-export/handler";
import { createHandler as createPrivacyMaintenance } from "../supabase/functions/privacy-maintenance/handler";
import { isolatedPlanningBackend } from "./lib/isolated-planning-backend.mjs";
import { openDev11Loopback } from "./lib/owned-dev11-loopback.mjs";
import { createNativeErasureCommands } from "./lib/owned-native-journal-erasure.mjs";
import { verifyPrivateJournalBrowser } from "./lib/private-journal-browser.mjs";
import { openPrivateJournalExportFixture } from "./lib/private-journal-export-fixture.mjs";
import { verifyPrivateJournalForms } from "./lib/private-journal-forms.mjs";

assert.equal(process.platform, "win32");
const webview = process.argv[2] === "--webview";
const browser = webview || process.argv[2] === "--browser";
const forms = process.argv[2] === "--forms";
assert.equal(process.argv.length, browser || forms ? 3 : 2);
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
const copyScope = fileURLToPath(
  new URL("./lib/owned-native-journal-copy-scope.ps1", import.meta.url),
);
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
        FIXTURE_COPY: copyScope,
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

function open(owner: string, initialize: boolean, noticeVersion = 1) {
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
      noticeVersion,
      verifyPath(path, folder) {
        assert.equal(folder ? path : dirname(path), directory);
        native(
          "$null=Assert-OwnedJournalPrivate $env:FIXTURE_PATH ($env:FIXTURE_IS_DIR -eq 'yes')",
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

async function endFixtureSession(token: string) {
  const response = await backend.request("auth", "/logout?scope=local", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, apikey: backend.anon },
  });
  assert.ok(response.ok);
  await response.body?.cancel();
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
  assert.ok(Number.isInteger(claims.exp) && claims.exp * 1000 > Date.now() + 15_000);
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
  const ordinary = await backend.createAccount("unmarked");
  const fixtureRun = /^planning-owner-([a-f0-9]{16})@example\.test$/.exec(owner.email)?.[1];
  assert.ok(fixtureRun);
  const token = await login(owner);
  const peerToken = await login(peer);
  const ordinaryToken = await login(ordinary);
  report.phase = "erasure_guards";
  await sql(await readFile(archiveFree, "utf8"));
  await sql(
    `INSERT INTO winesnap_native_erasure.binding (owner, installation) VALUES ('${owner.id}', '${installation}'); NOTIFY pgrst, 'reload schema';`,
  );
  await assert.rejects(sql(`SELECT public.request_account_erasure('${owner.id}');`));
  await assert.rejects(sql(`DELETE FROM auth.users WHERE id='${owner.id}';`));
  await assert.rejects(sql(`UPDATE auth.users SET deleted_at=now() WHERE id='${owner.id}';`));
  assert.equal(
    await sql(`SELECT count(*) FROM public.privacy_erasure_receipts WHERE user_id='${owner.id}';`),
    "0",
  );
  assert.equal(
    await sql(`BEGIN;
    DROP SCHEMA winesnap_native_erasure CASCADE;
    DO $$ BEGIN PERFORM public.request_account_erasure('${owner.id}'); END $$;
    SELECT public.claim_account_erasure('${owner.id}');
    ROLLBACK;`),
    "t",
  );
  report.ordinaryWorkerSafeWithoutNativeSchema = true;

  const rpc = (instance: string) => "/rpc/windows_journal_session_access?_installation=" + instance;
  const rpcPath = rpc(installation);
  let beforeAccess: ((bearer: string) => Promise<void>) | undefined;
  const access = (actor: string, instance = installation) =>
    backend.request("rest", rpc(instance), {
      headers: { authorization: `Bearer ${actor}`, apikey: backend.anon },
    });
  relay = createServer((req, res) => {
    void (async () => {
      const auth = req.url === "/auth/v1/user";
      if (
        (!auth && req.url !== "/rest/v1" + rpcPath) ||
        req.method !== "GET" ||
        typeof req.headers.authorization !== "string" ||
        req.headers["content-length"] ||
        req.headers["transfer-encoding"]
      )
        return res.writeHead(404).end();
      if (!auth) await beforeAccess?.(req.headers.authorization);
      const response = await backend.request(auth ? "auth" : "rest", auth ? "/user" : rpcPath, {
        headers: { authorization: req.headers.authorization, apikey: backend.anon },
      });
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
  const admin = createClient(authOrigin, backend.serviceRole, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      async fetch(input, init) {
        const request = new Request(input, init);
        const url = new URL(request.url);
        assert.equal(url.origin, authOrigin);
        const path = url.pathname.match(/^\/(auth|rest)\/v1(\/[a-zA-Z0-9_./-]+)$/);
        assert.ok(path);
        return backend.request(path[1], path[2] + url.search, {
          method: request.method,
          headers: Object.fromEntries(request.headers),
          body: request.body ? await request.text() : undefined,
        });
      },
    },
  });
  const cron = randomBytes(32).toString("hex");
  const maintenance = createPrivacyMaintenance({
    admin: () => admin,
    erase: runAccountErasure,
    env: (key) => (key === "PRIVACY_CRON_SECRET" ? cron : "true"),
  });
  async function ordinaryMaintenance() {
    const response = await maintenance(
      new Request(authOrigin + "/api/privacy/privacy-maintenance", {
        method: "POST",
        headers: { authorization: `Bearer ${cron}`, "content-type": "application/json" },
        body: '{"execute":true}',
      }),
    );
    assert.equal(response.status, 200);
    return (await response.json()).completed;
  }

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
  const exposedStore: Pick<WindowsJournalStore, "command" | "confirm"> = {
    command: (...args) => store!.command(...args),
    confirm: (...args) => store!.confirm(...args),
  };
  const isolated = {
    enabled: true,
    fixtureBuildKey,
    fixtureRun,
    authOrigin,
    anonKey: backend.anon,
    proof,
    store: exposedStore,
    installation,
    owner: owner.id,
  };
  const dormant = createWindowsJournalRuntime({ ...isolated, enabled: false });
  assert.equal((await dormant()).status, 404);
  const runtime = createWindowsJournalRuntime(isolated);
  const verifyViewer = createWindowsJournalViewerBinding(isolated);
  const commands = createNativeErasureCommands({
    pin: backend.journalJobPin(installation),
    installation,
    owner: owner.id,
    isolated: true,
  });
  assert.equal(await commands.verifyBinding(), true);
  let queueAvailable = true;
  let queueCalls = 0;
  let acknowledgement: "unavailable" | "response_lost" | "normal" = "unavailable";
  const erasure = createWindowsJournalErasure({
    owner: owner.id,
    currentStore: () => store,
    async queue(actor, operation) {
      queueCalls++;
      assert.equal(store!.command(actor, { action: "read" }).status, 403);
      if (!queueAvailable) throw new Error("Synthetic receipt outage");
      return commands.queue(actor, operation);
    },
    async acknowledgePurge(actor, operation) {
      assert.equal(store!.erasureState(actor)?.purged, true);
      if (acknowledgement === "unavailable") return false;
      const confirmed = await commands.acknowledgePurge(actor, operation);
      if (confirmed && acknowledgement === "response_lost")
        throw new Error("Synthetic lost acknowledgement");
      return confirmed;
    },
  });
  const eraseAccount = createWindowsAccountErasureHandler({
    ...isolated,
    owner: owner.id,
    erasure,
  });
  exports = await openPrivateJournalExportFixture(out);
  let revokeOnWrite = false;
  let beforeExportConfirmation: (() => Promise<void>) | undefined;
  bridge = await openDev11Loopback({
    proof,
    localHandler: runtime,
    eraseAccount,
    pageOrigin,
    port: 0,
    writeExport: (bytes, options) =>
      exports!.write(bytes, {
        ...options,
        async confirm() {
          if (revokeOnWrite) store!.setHold(true);
          await beforeExportConfirmation?.();
          return options.confirm();
        },
      }),
  });
  const bridgeAddress = bridge.address();
  assert.ok(bridgeAddress && typeof bridgeAddress !== "string");
  const call = (
    path: "journal" | "export" | "account-erasure",
    account: string,
    body: object,
    origin = pageOrigin,
    signal = AbortSignal.timeout(42_000),
  ) =>
    fetch(`http://127.0.0.1:${bridgeAddress.port}/api/dev11/${path}`, {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: `Bearer ${account}`,
        "Content-Type": "application/json",
        // Windows file checks can outlive an idle fixture connection.
        Connection: "close",
      },
      body: JSON.stringify(body),
      signal,
      redirect: "error",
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
  report.phase = "native_installation_bound_identity";
  const mismatch = randomUUID();
  assert.equal(await (await access(token)).json(), "active");
  assert.equal(await (await access(peerToken)).json(), "unbound");
  assert.equal(await (await access(token, mismatch)).json(), "unavailable");
  assert.equal((await access(backend.anon)).ok, false);
  assert.equal((await access(backend.serviceRole)).ok, false);
  await sql(`
    BEGIN;
    DO $$
    DECLARE
      owner_session uuid;
      peer_session uuid;
      claim text;
    BEGIN
      SELECT id INTO STRICT owner_session FROM auth.sessions WHERE user_id = '${owner.id}' LIMIT 1;
      SELECT id INTO STRICT peer_session FROM auth.sessions WHERE user_id = '${peer.id}' LIMIT 1;
      FOREACH claim IN ARRAY ARRAY[NULL::text, 'not-a-uuid', peer_session::text] LOOP
        PERFORM set_config('request.jwt.claims', jsonb_build_object(
          'sub', '${owner.id}', 'role', 'authenticated', 'session_id', claim
        )::text, true);
        IF public.windows_journal_session_access('${installation}') IS DISTINCT FROM 'unavailable'
          THEN RAISE EXCEPTION 'Invalid fixture session claim was accepted'; END IF;
      END LOOP;
      PERFORM set_config('request.jwt.claims', jsonb_build_object(
        'sub', '${owner.id}', 'role', 'authenticated', 'session_id', owner_session
      )::text, true);
      IF public.windows_journal_session_access('${installation}') IS DISTINCT FROM 'active'
        THEN RAISE EXCEPTION 'Active fixture session was not recognized'; END IF;
      UPDATE auth.sessions SET not_after = now() - interval '1 minute' WHERE id = owner_session;
      IF public.windows_journal_session_access('${installation}') IS DISTINCT FROM 'unavailable'
        THEN RAISE EXCEPTION 'Expired fixture session was accepted'; END IF;
    END $$;
    ROLLBACK;`);
  assert.equal(
    await sql(`SELECT to_regprocedure('public.windows_journal_access(uuid)') IS NULL
      AND NOT has_table_privilege('authenticated', 'auth.sessions', 'SELECT')
      AND NOT has_table_privilege('anon', 'auth.sessions', 'SELECT');`),
    "t",
  );
  report.sessionClaimAndExpiryScoped = true;
  await sql(`UPDATE winesnap_native_erasure.binding SET installation='${mismatch}';`);
  assert.equal(await commands.verifyBinding(), false);
  assert.equal((await call("journal", token, { action: "read" })).status, 401);
  const deletionProbe = { action: "delete_account", confirm: "delete_account" };
  const checkErasure = { action: "check_delete_account" };
  assert.equal((await call("account-erasure", token, deletionProbe)).status, 503);
  assert.equal((await call("account-erasure", peerToken, deletionProbe)).status, 503);
  assert.equal((await call("account-erasure", token, checkErasure)).status, 503);
  assert.equal(store.erasureState(owner.id), undefined);
  await sql(`UPDATE winesnap_native_erasure.binding SET installation='${installation}';`);
  report.nativeInstallationBoundIdentity = true;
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
  let { state: enabled } = await enable.json();
  const reading = {
    method: "breath",
    unit: "ppm",
    value: "421.013",
    at: new Date(Date.now() - 10_000).toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
  const writeReading = async () => {
    const saved = await call("journal", token, {
      action: "addReading",
      revision: enabled.readingsChoice.revision,
      reading,
    });
    assert.equal(saved.status, 200);
    assert.deepEqual((await saved.json()).state.readings[0].reading, reading);
  };

  if (!browser && !forms) {
    report.phase = "private_values_outside_ordinary_exports_and_logs";
    const ordinaryWine = "Synthetic ordinary scope control";
    const seeded = await admin.from("wines").insert({
      user_id: owner.id,
      wine_name: ordinaryWine,
      is_public: false,
    });
    assert.equal(seeded.error, null);
    const exportOrdinary = createPrivacyExport({
      admin: () => admin,
      erase: runAccountErasure,
      env: (key) =>
        [
          "KITCHEN_CORE_ENABLED",
          "AI_CHEF_ENABLED",
          "MEALS_ENABLED",
          "OWNED_MEAL_PHOTO_EXPORT",
        ].includes(key)
          ? "true"
          : undefined,
    });
    const ordinarySnapshot = async () => {
      const response = await exportOrdinary(
        new Request(authOrigin + "/privacy-export", {
          method: "POST",
          headers: { authorization: `Bearer ${token}` },
        }),
      );
      assert.equal(response.status, 200);
      const payload = await response.json();
      assert.equal(payload.account.id, owner.id);
      assert.deepEqual(
        payload.tables.wines.map(({ wine_name }: { wine_name: string }) => wine_name),
        [ordinaryWine],
      );
      for (const table of [
        "ai_messages",
        "food_signals",
        "analytics_events",
        "taste_profile",
        "kitchen_photo_meals",
      ])
        assert.ok(Array.isArray(payload.tables[table]));
      // The export consumes its own quota and assigns a new export timestamp.
      delete payload.tables.ai_rate_limits;
      delete payload.exported_at;
      return payload;
    };
    const before = await ordinarySnapshot();
    const originalFetch = globalThis.fetch;
    const methods = ["debug", "error", "info", "log", "warn"] as const;
    const originalConsole = methods.map((method) => console[method]);
    const localJournal = `http://127.0.0.1:${bridgeAddress.port}/api/dev11/journal`;
    let messages = 0,
      identityRequests = 0,
      unexpectedRequests = 0;
    for (const method of methods)
      console[method] = () => {
        messages++;
      };
    globalThis.fetch = (input, init) => {
      const request = new Request(input, init);
      if (request.url === localJournal && request.method === "POST") return originalFetch(request);
      if (
        [`${authOrigin}/auth/v1/user`, `${authOrigin}/rest/v1${rpcPath}`].includes(request.url) &&
        request.method === "GET" &&
        request.body === null &&
        [...request.headers.keys()].sort().join(",") === "apikey,authorization"
      ) {
        identityRequests++;
        return originalFetch(request);
      }
      unexpectedRequests++;
      return Promise.reject(new Error("Unexpected traffic in private journal fixture"));
    };
    try {
      await writeReading();
      const goalEnabled = await call("journal", token, {
        action: "enable",
        feature: "goal",
        notice: 1,
        revision: enabled.goalChoice.revision,
      });
      assert.equal(goalEnabled.status, 200);
      const goal = { period: "meal", grams: "37.291" };
      const goalSaved = await call("journal", token, {
        action: "setGoal",
        goal,
        revision: (await goalEnabled.json()).state.goalChoice.revision,
      });
      assert.equal(goalSaved.status, 200);
      const { state: visible } = await goalSaved.json();
      assert.deepEqual(visible.goal, goal);
      assert.deepEqual(visible.readings[0].reading, reading);
      const after = await ordinarySnapshot();
      assert.equal(JSON.stringify(after).includes(reading.value), false);
      assert.equal(JSON.stringify(after).includes(goal.grams), false);
      assert.deepEqual(after, before);
      const goalDisabled = await call("journal", token, {
        action: "disable",
        feature: "goal",
        revision: visible.goalChoice.revision,
      });
      assert.equal(goalDisabled.status, 200);
      enabled = (await goalDisabled.json()).state;
      assert.equal(enabled.goal, null);
      assert.deepEqual(enabled.readings[0].reading, reading);
    } finally {
      globalThis.fetch = originalFetch;
      methods.forEach((method, index) => {
        console[method] = originalConsole[index];
      });
    }
    assert.equal(messages, 0);
    assert.equal(unexpectedRequests, 0);
    assert.ok(identityRequests > 0);
    report.activeNativeValuesLeftOrdinaryExportUnchanged = true;
    report.privateFixtureUsedOnlyBodylessIdentityAndJournalNetwork = true;
    report.privateFixtureProducedNoApplicationConsoleOutput = true;
  } else await writeReading();
  report.phase = "held_archive_capture_deferred";
  store.setHold(true);
  const heldTick = await archive.tick();
  assert.ok(heldTick.healthPublished && "archiveWritten" in heldTick && !heldTick.archiveWritten);
  assert.deepEqual(await readdir(join(archiveRoot, "archives")), []);
  const heldAfterTick = await call("journal", token, { action: "read" });
  assert.equal(heldAfterTick.status, 200);
  const heldState = await heldAfterTick.json();
  assert.equal(heldState.maintenancePaused, true);
  assert.deepEqual(heldState.state.readings, []);
  report.heldMaintenanceDidNotCreateArchive = true;
  store.setHold(false);
  await tick();
  const archiveNames = await readdir(join(archiveRoot, "archives"));
  assert.equal(archiveNames.length, 1);
  store.setHold(true);
  assert.ok(store.prepareArchiveRestore(owner.id));
  assert.deepEqual(await archive.restore(archiveNames[0]), { completed: false });
  report.unknownControlContinuityRefusedRestore = true;
  store.setHold(false);
  await tick();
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

  if (!browser && !forms) {
    report.phase = "native_store_scope_changes_while_open";
    assert.equal(store.setHold(true), true);
    const beforeScopeLoss = store.prepareArchiveRestore(owner.id);
    assert.ok(beforeScopeLoss);
    assert.equal(store.setHold(false), true);
    await tick();
    const prepared = store.command(owner.id, { action: "read" });
    assert.ok(prepared.status === 200 && prepared.state.readings.length === 1);
    const setInheritance = (inherit: boolean) =>
      native(
        `
      $target = Assert-OwnedJournalPrivate $env:FIXTURE_PATH $true
      $item = Get-Item -LiteralPath $target
      $acl = Get-Acl -LiteralPath $target
      $system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
      $inheritable = [Security.AccessControl.FileSystemAccessRule]::new(
        $system, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
      $direct = [Security.AccessControl.FileSystemAccessRule]::new($system, 'FullControl', 'Allow')
      ${inherit ? "$acl.RemoveAccessRuleSpecific($direct); $acl.AddAccessRule($inheritable)" : "$acl.RemoveAccessRuleSpecific($inheritable); $acl.AddAccessRule($direct)"}
      [IO.FileSystemAclExtensions]::SetAccessControl($item, $acl)
    `,
        directory,
        true,
      );
    try {
      // Alter only SYSTEM's inheritance on this disposable directory; no new account gets access.
      setInheritance(false);
      assert.equal(store.confirm(owner.id, prepared.stamp, prepared.expiresAt), false);
      const denied = await call("journal", token, { action: "read" });
      assert.equal(denied.status, 503);
      assert.equal(await denied.text(), "");
      const noExport = await call("export", token, input);
      assert.equal(noExport.status, 503);
      assert.equal(await noExport.text(), "");
      const tickDuringScopeLoss = await archive.tick();
      assert.equal(tickDuringScopeLoss.healthPublished, false);
      assert.deepEqual(await readdir(join(archiveRoot, "archives")), archiveNames);
    } finally {
      setInheritance(true);
    }
    report.phase = "native_store_scope_stays_closed_after_acl_restored";
    assert.equal((await call("journal", token, { action: "read" })).status, 503);
    store.close();
    store = open(owner.id, false);
    const reopened = await call("journal", token, { action: "read" });
    assert.equal(reopened.status, 200);
    const reopenedState = await reopened.json();
    assert.equal(reopenedState.maintenancePaused, true);
    assert.deepEqual(reopenedState.state.readings, []);
    report.phase = "native_store_scope_fresh_release";
    assert.equal(store.setHold(false), false);
    assert.equal(
      await store.releaseColdHold(owner.id, (digest) => digest === beforeScopeLoss.authority),
      true,
    );
    await tick();
    const released = await call("journal", token, { action: "read" });
    assert.equal(released.status, 200);
    assert.deepEqual((await released.json()).state.readings[0].reading, reading);
    report.changedWindowsStoreAclWithheldReadsExportsAndHealthUntilHeldReopen = true;
  }

  report.phase = "terminated_journal_sessions";
  const signedOut = await login(owner);
  assert.equal(await (await access(signedOut)).json(), "active");
  await endFixtureSession(signedOut);
  assert.equal(await (await access(signedOut)).json(), "unavailable");
  assert.equal(await verifyViewer(signedOut), false);
  for (const [path, body] of [
    ["journal", { action: "read" }],
    [
      "journal",
      { action: "disable", feature: "readings", revision: enabled.readingsChoice.revision },
    ],
    ["export", input],
  ] as const) {
    const denied = await call(path, signedOut, body);
    assert.equal(denied.status, 401);
    assert.equal(await denied.text(), "");
  }
  assert.ok([401, 503].includes((await call("account-erasure", signedOut, deletionProbe)).status));
  const deniedStatus = await call("account-erasure", signedOut, checkErasure);
  assert.ok([401, 503].includes(deniedStatus.status));
  assert.equal(await deniedStatus.text(), "");
  assert.equal(store.erasureState(owner.id), undefined);
  report.signedOutUnexpiredSessionDeniedBeforeJournalUse = true;

  const inFlight = await login(owner);
  let verifications = 0;
  beforeAccess = async (bearer) => {
    if (bearer === `Bearer ${inFlight}` && ++verifications === 2) await endFixtureSession(inFlight);
  };
  try {
    const withheld = await call("journal", inFlight, { action: "read" });
    assert.equal(withheld.status, 409);
    assert.equal(await withheld.text(), "");
    assert.equal(verifications, 2);
  } finally {
    beforeAccess = undefined;
  }
  report.sessionTerminationWithheldPreparedRead = true;

  const exporting = await login(owner);
  let confirmations = 0;
  beforeExportConfirmation = async () => {
    if (++confirmations === 2) await endFixtureSession(exporting);
  };
  try {
    const withheld = await call("export", exporting, input);
    assert.equal(withheld.status, 409);
    assert.equal(await withheld.text(), "");
    assert.equal(confirmations, 2);
  } finally {
    beforeExportConfirmation = undefined;
  }
  assert.deepEqual((await exports.read(receipt.file)).readings[0].reading, reading);
  const stillActive = await call("journal", token, { action: "read" });
  assert.equal(stillActive.status, 200);
  assert.deepEqual((await stillActive.json()).state.readings[0].reading, reading);
  report.sessionTerminationWithheldExportWithoutRevokingOtherSession = true;

  revokeOnWrite = true;
  try {
    assert.equal((await call("export", token, input)).status, 409);
  } finally {
    revokeOnWrite = false;
  }
  await exports.read(receipt.file);
  report.localAuthAndProtectedExportPassed = true;

  report.phase = "erasure_authorization";
  const deletion = { action: "delete_account", confirm: "delete_account" };
  assert.equal(
    (await call("account-erasure", token, deletion, "https://example.invalid")).status,
    404,
  );
  assert.equal((await call("account-erasure", token, { ...deletion, owner: peer.id })).status, 400);
  assert.equal((await call("account-erasure", ordinaryToken, deletion)).status, 401);
  assert.equal((await call("account-erasure", peerToken, deletion)).status, 204);
  const statusBefore = await call("account-erasure", token, checkErasure);
  assert.equal(statusBefore.status, 200);
  assert.match(statusBefore.headers.get("cache-control") ?? "", /no-store/);
  assert.deepEqual(await statusBefore.json(), { complete: false, queued: false });
  assert.equal((await call("account-erasure", peerToken, checkErasure)).status, 401);
  assert.equal((await call("account-erasure", ordinaryToken, checkErasure)).status, 401);
  assert.equal(
    (await call("account-erasure", token, { ...checkErasure, owner: peer.id })).status,
    400,
  );
  assert.equal(
    (await call("account-erasure", token, checkErasure, "https://example.invalid")).status,
    404,
  );
  assert.equal(queueCalls, 0);
  await sql(
    `UPDATE auth.users SET last_sign_in_at=now() - interval '20 minutes' WHERE id='${owner.id}';`,
  );
  const stale = await call("account-erasure", token, deletion);
  assert.equal(stale.status, 403);
  assert.deepEqual(await stale.json(), { error: "reauthentication_required" });
  assert.equal((await call("account-erasure", token, checkErasure)).status, 403);
  await sql(`UPDATE auth.users SET last_sign_in_at=now() WHERE id='${owner.id}';`);
  assert.equal((await erasure.retry()).queued, false);
  assert.equal(store.erasureState(owner.id), undefined);
  report.boundErasureAuthorizationPassed = true;

  if (browser || forms) {
    report.phase = forms ? "native_forms" : "native_browser";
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
    if (forms) {
      await verifyPrivateJournalForms({
        backend,
        owner: { ...owner, token },
        peer: { ...peer, token: peerToken },
        ordinaryToken,
        verifyViewer,
        verifyWrongInstallation: createWindowsJournalViewerBinding({
          ...isolated,
          installation: randomUUID(),
        }),
        post: (
          path: Parameters<typeof call>[0],
          actor: string,
          body: object,
          signal: AbortSignal,
        ) => call(path, actor, body, pageOrigin, signal),
        exports,
        priorExport: receipt.file,
        hold: () => assert.equal(store!.setHold(true), true),
        report,
      });
      assert.equal(report.isolatedFormsPassed, true);
    } else {
      await verifyPrivateJournalBrowser({
        backend,
        owner,
        peer,
        handler: runtime,
        proof,
        report,
        eraseAccount,
        erasureOperation: () => store?.erasureState(owner.id)?.id,
        webview,
        maintenance: {
          hold: async () => assert.equal(store!.setHold(true), true),
          release: async () => assert.equal(store!.setHold(false), true),
          tick,
          async supersedeNotice() {
            assert.equal(store!.setHold(true), true);
            const beforeVersionChange = store!.prepareArchiveRestore(owner.id);
            assert.ok(beforeVersionChange);
            store!.close();
            store = open(owner.id, false, 2);
            assert.equal(
              await store.releaseColdHold(
                owner.id,
                (digest) => digest === beforeVersionChange.authority,
              ),
              true,
            );
            await tick();
          },
        },
      });
      assert.equal(report.isolatedBrowserPassed, true);
      assert.equal(report.profileRequestedNativeErasure, true);
      assert.equal(report.supersededChoiceWithdrawalPassed, true);
    }
  } else {
    queueAvailable = false;
    assert.equal((await call("account-erasure", token, deletion)).status, 503);
    assert.equal(store.command(owner.id, { action: "read" }).status, 403);
    const callsBefore = queueCalls;
    const notQueued = await call("account-erasure", token, checkErasure);
    assert.equal(notQueued.status, 200);
    assert.deepEqual(await notQueued.json(), { complete: false, queued: false });
    assert.equal(queueCalls, callsBefore);
    report.unqueuedHoldHasNoConfirmedReceipt = true;
    assert.equal(await ordinaryMaintenance(), 0);
    store.close();
    store = open(owner.id, false);
    queueAvailable = true;
    assert.deepEqual(await erasure.retry(), { queued: true, readyForAuthDeletion: false });
    report.unqueuedHoldRetriedAfterRestart = true;
  }

  report.phase = "durable_erasure_retry";
  const operation = store.erasureState(owner.id);
  assert.ok(operation?.purged && !operation.acknowledged);
  const wrongInstallation = randomUUID();
  const wrongCommands = createNativeErasureCommands({
    pin: backend.journalJobPin(wrongInstallation),
    installation: wrongInstallation,
    owner: owner.id,
    isolated: true,
  });
  assert.equal(await wrongCommands.queue(owner.id, operation.id), false);
  assert.equal(await wrongCommands.acknowledgePurge(owner.id, operation.id), false);
  assert.equal(await commands.queue(owner.id, randomUUID()), false);
  assert.equal(await commands.acknowledgePurge(peer.id, operation.id), false);
  assert.equal((await call("journal", token, { action: "read" })).status, 401);
  assert.equal(await sql(`SELECT public.privacy_account_active('${owner.id}');`), "f");
  assert.equal(await (await access(token)).json(), "erasing");
  assert.equal(await verifyViewer(token), false);
  assert.equal(await verifyViewer(token, "erasure-status"), true);
  assert.equal(await verifyViewer(signedOut, "erasure-status"), false);
  await sql(
    `UPDATE auth.users SET last_sign_in_at=now() - interval '20 minutes' WHERE id='${owner.id}';`,
  );
  assert.equal(await verifyViewer(token, "erasure-status"), false);
  await sql(`UPDATE auth.users SET last_sign_in_at=now() WHERE id='${owner.id}';`);
  report.erasureStatusViewerRequiresPendingAndRecentLiveSession = true;
  const callsBeforeStatus = queueCalls;
  const queuedStatus = await call("account-erasure", token, checkErasure);
  assert.equal(queuedStatus.status, 200);
  assert.deepEqual(await queuedStatus.json(), { complete: false, queued: true });
  assert.equal((await call("account-erasure", peerToken, checkErasure)).status, 401);
  assert.equal(queueCalls, callsBeforeStatus);
  assert.deepEqual(store.erasureState(owner.id), operation);
  report.confirmedErasureStatusReadWithoutRetry = true;
  const repeated = await call("account-erasure", token, deletion);
  assert.equal(repeated.status, 202);
  assert.deepEqual(await repeated.json(), { complete: false, queued: true });
  assert.equal(store.erasureState(owner.id)?.id, operation.id);
  await assert.rejects(sql(`DELETE FROM auth.users WHERE id='${owner.id}';`));
  await assert.rejects(sql(`UPDATE auth.users SET deleted_at=now() WHERE id='${owner.id}';`));
  await sql(`SELECT public.request_account_erasure('${ordinary.id}');`);
  assert.equal(await ordinaryMaintenance(), 1);
  assert.equal(
    await sql(`SELECT attempts FROM public.account_erasure_jobs WHERE user_id='${owner.id}';`),
    "0",
  );
  assert.equal(await sql(`SELECT count(*) FROM auth.users WHERE id='${ordinary.id}';`), "0");
  assert.equal(await sql(`SELECT count(*) FROM auth.users WHERE id='${owner.id}';`), "1");
  report.ordinaryWorkerWaitedForPurge = true;
  acknowledgement = "response_lost";
  assert.deepEqual(await erasure.retry(), { queued: true, readyForAuthDeletion: false });
  assert.equal(await ordinaryMaintenance(), 1);
  assert.equal(await sql(`SELECT count(*) FROM auth.users WHERE id='${owner.id}';`), "0");
  assert.equal(await sql(`SELECT count(*) FROM auth.users WHERE id='${peer.id}';`), "1");
  store.close();
  store = open(owner.id, false);
  acknowledgement = "normal";
  assert.deepEqual(await erasure.retry(), { queued: true, readyForAuthDeletion: true });
  assert.equal(store.erasureState(owner.id)?.acknowledged, true);
  assert.equal(await ordinaryMaintenance(), 0);
  assert.equal(store.command(owner.id, { action: "read" }).status, 403);
  assert.equal((await call("journal", token, { action: "read" })).status, 401);
  const deletedStatus = await call("account-erasure", token, checkErasure);
  assert.ok([401, 503].includes(deletedStatus.status));
  assert.equal(await deletedStatus.text(), "");
  assert.equal(await verifyViewer(token, "erasure-status"), false);
  report.erasureAndRestartPassed = true;
  report.phase = "complete";
  report.completed = true;
} catch (error) {
  report.completed = false;
  report.errorKind = error instanceof Error ? error.name : "unknown";
  if (error instanceof Error) {
    report.checkLine = Number(
      /check-isolated-native-journal\.ts:(\d+)/.exec(error.stack ?? "")?.[1] ?? 0,
    );
    const cause = (error.cause as { code?: string } | undefined)?.code;
    if (typeof cause === "string" && /^[A-Z0-9_]{1,32}$/.test(cause)) report.causeCode = cause;
  }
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
