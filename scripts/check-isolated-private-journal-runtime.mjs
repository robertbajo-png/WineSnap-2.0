import assert from "node:assert/strict";
import { mkdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isolatedPlanningBackend } from "./lib/isolated-planning-backend.mjs";
import {
  journalExportWebRevision,
  journalWebRevision,
} from "./lib/owned-private-journal-delivery.mjs";
import { createOwnedJournalOperator } from "./lib/owned-private-journal-operator.mjs";
import { openPrivateJournalExportFixture } from "./lib/private-journal-export-fixture.mjs";

const mode = process.argv[2];
assert.ok(
  process.platform === "win32" &&
    process.argv.length <= 3 &&
    [undefined, "--protected-export"].includes(mode),
);
const protectedExport = mode === "--protected-export";
const webRevision = protectedExport ? journalExportWebRevision : journalWebRevision;
const report = {
  synthetic: true,
  installedAppTouched: false,
  productionTouched: false,
  hostedTestTouched: false,
  appSource: webRevision,
  completed: false,
  phase: "boot",
};
const backend = isolatedPlanningBackend(report, {
  meals: true,
  privateJournal: true,
  journalRuntime: true,
});
const sql = backend.journalFixtureSql;
const ddl = (name) => readFile(new URL("../config/owned-windows/" + name, import.meta.url), "utf8");
const stage = (phase) => {
  report.phase = phase;
  console.log("DEV11 runtime " + phase);
};

async function signIn(account) {
  const response = await backend.request("auth", "/token?grant_type=password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.ok(session.user.id === account.id && typeof session.access_token === "string");
  return session.access_token;
}

async function verifyCompiledProtectedExport(
  runtime,
  { token, peerToken, input, snapshot, expireMaintenance },
) {
  const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
  assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(root));
  const directory = join(root, "dist");
  await mkdir(directory).catch((error) => {
    if (error.code !== "EEXIST") throw error;
  });
  const storage = await openPrivateJournalExportFixture(directory);
  let bridge,
    expireOnConfirm = false,
    expiredDuringExport = false;
  let writes = 0,
    rechecks = 0;
  try {
    bridge = await runtime.openExportBridge((bytes, options) => {
      writes++;
      return storage.write(bytes, {
        ...options,
        async confirm() {
          rechecks++;
          if (expireOnConfirm) {
            await expireMaintenance();
            expireOnConfirm = false;
            expiredDuringExport = true;
          }
          return options.confirm();
        },
      });
    });
    const request = async (account, status) => {
      const response = await bridge.export(account, input);
      assert.equal(response.status, status);
      assert.match(response.headers.get("cache-control") ?? "", /no-store/);
      assert.equal(response.headers.get("content-disposition"), null);
      if (status === 200) return response.json();
      assert.equal(await response.text(), "");
    };
    const receipt = await request(token, 200);
    assert.deepEqual(Object.keys(receipt), ["file"]);
    assert.deepEqual(await storage.read(receipt.file), snapshot);
    report.compiledProtectedExportSavedOnlyWithReceipt = true;
    await request(peerToken, 403);
    assert.equal(writes, 1);
    assert.equal(rechecks, 1);
    report.compiledProtectedExportPeerRefused = true;
    stage("compiled_maintenance_expires_between_file_checks");
    expireOnConfirm = true;
    await request(token, 409);
    assert.equal(writes, 2);
    assert.equal(rechecks, 2);
    assert.equal(expiredDuringExport, true);
    // Read verifies that the directory still holds just the original completed export.
    assert.deepEqual(await storage.read(receipt.file), snapshot);
    report.compiledLateMaintenanceRefusedNewFile = true;
  } finally {
    try {
      await bridge?.close();
    } finally {
      await storage.close();
    }
    report.compiledProtectedExportFixtureCleaned = true;
  }
}

async function accept() {
  await backend.boot();
  assert.equal(report.isolatedMigrationsApplied, 42);
  stage("synthetic_identities");
  const owner = await backend.createAccount("owner");
  const peer = await backend.createAccount("peer");
  const unmarked = await backend.createAccount("unmarked");
  stage("synthetic_signins");
  const token = await signIn(owner);
  const peerToken = await signIn(peer);
  const unmarkedToken = await signIn(unmarked);
  stage("initialize_singleton_scope");
  await sql(await ddl("dev11.sql"));
  assert.match(owner.id, /^[a-f0-9-]{36}$/);
  assert.match(unmarked.id, /^[a-f0-9-]{36}$/);
  await sql(`INSERT INTO winesnap_dev11_control.installation DEFAULT VALUES;
    INSERT INTO winesnap_dev11_control.account(owner) VALUES ('${owner.id}');`);
  stage("compiled_runtime_without_operations");
  const runtime = await backend.startJournalRuntime(webRevision);
  assert.equal((await runtime.request("journal", token, { action: "read" }, false)).status, 404);
  async function call(input, { account = token, target = "journal", status = 200 } = {}) {
    const response = await runtime.request(target, account, input);
    assert.equal(response.status, status);
    assert.match(response.headers["cache-control"] ?? "", /no-store/);
    const payload = JSON.parse(response.body.toString("utf8"));
    if (status !== 200) {
      assert.deepEqual(payload, { error: "private_journal_unavailable" });
      assert.equal(response.headers["content-disposition"], null);
    } else if (target === "export") {
      assert.equal(
        response.headers["content-disposition"],
        'attachment; filename="winesnap-privat-journal.json"',
      );
    }
    return payload;
  }
  const command = async (input) => (await call(input)).state;
  await call({ action: "read" }, { account: "invalid_fixture_token_12345", status: 401 });
  await call({ action: "read" }, { status: 503 });
  report.noUngatedFallback = true;

  stage("compiled_runtime_with_operations");
  await sql(await ddl("dev11-operations.sql"));
  const paused = await call({ action: "read" });
  assert.equal(paused.maintenancePaused, true);
  assert.deepEqual(paused.state.readings, []);
  const enable = (feature, revision) => ({ action: "enable", feature, revision, notice: 1 });
  await call(enable("goal", paused.state.goalChoice.revision), { status: 403 });

  const journalId = await sql("SELECT identity FROM winesnap_dev11_control.installation;");
  const { backendId } = backend.journalJobPin(journalId);
  const operator = createOwnedJournalOperator({ execute: sql, backendId, journalId });
  async function healthyTick() {
    const attempt = await operator.begin();
    assert.ok(attempt);
    assert.equal(await operator.prune(attempt), 0);
    // Simulate a healthy tick here; the real vault job is exercised separately.
    assert.equal(await operator.pass(attempt), true);
  }
  assert.equal(
    await sql(`SELECT bool_or(has_function_privilege(role_name::name,
      'winesnap_dev11_control.set_access_hold(uuid,boolean)','EXECUTE'))
      FROM (VALUES ('anon'),('authenticated'),('authenticator'),('service_role'),
      ('winesnap_dev11_api')) AS client_roles(role_name);`),
    "f",
  );
  await healthyTick();
  assert.equal((await call({ action: "read" })).maintenancePaused, true);
  assert.equal(await operator.setAccessHold(false), true);
  assert.equal((await call({ action: "read" })).maintenancePaused, true);
  await healthyTick();
  stage("reject_self_marked_draft_account");
  const setFixtureOwner = (from, to) =>
    sql(`UPDATE winesnap_dev11_control.account
    SET owner = '${to}' WHERE owner = '${from}' AND goal_consent_at IS NULL
    AND readings_consent_at IS NULL RETURNING 1;`);
  assert.equal(await setFixtureOwner(owner.id, unmarked.id), "1");
  const readUnmarkedFixture = async () =>
    JSON.parse(
      await sql(
        `SELECT winesnap_dev11_control.guarded_command('${unmarked.id}','{"action":"read"}');`,
      ),
    );
  const enrolled = await readUnmarkedFixture();
  assert.equal(enrolled.status, 200);
  assert.notEqual(enrolled.maintenancePaused, true);
  assert.equal(typeof enrolled.expiresAt, "string");
  assert.equal(enrolled.state.goalChoice.enabled, false);
  await call({ action: "read" }, { account: unmarkedToken, status: 401 });
  await call(enable("goal", enrolled.state.goalChoice.revision), {
    account: unmarkedToken,
    status: 401,
  });
  assert.equal((await readUnmarkedFixture()).state.goalChoice.enabled, false);
  assert.equal(await setFixtureOwner(unmarked.id, owner.id), "1");
  report.compiledDraftDeniedSelfMarkedAccount = true;
  let state = await command({ action: "read" });
  assert.ok(state.goalChoice.enabled === false && state.readingsChoice.enabled === false);
  state = await command(enable("goal", state.goalChoice.revision));
  assert.equal(state.readingsChoice.enabled, false);
  const goal = { period: "meal", grams: "42" };
  state = await command({ action: "setGoal", revision: state.goalChoice.revision, goal });
  state = await command(enable("readings", state.readingsChoice.revision));
  const reading = {
    method: "blood",
    unit: "mmol/L",
    value: "1.23",
    at: new Date(Date.now() - 60_000).toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
  const add = { action: "addReading", revision: state.readingsChoice.revision, reading };
  await call({ ...add, reading: { ...reading, unit: "ppm" } }, { status: 400 });
  state = await command(add);
  assert.deepEqual(
    state.readings.map((row) => row.reading),
    [reading],
  );
  await call({ action: "read" }, { account: peerToken, status: 403 });
  const exportCommand = {
    action: "export",
    goalRevision: state.goalChoice.revision,
    readingsRevision: state.readingsChoice.revision,
  };
  const exported = await call(exportCommand, { target: "export" });
  assert.deepEqual(exported, {
    version: 1,
    goal,
    readings: [{ id: state.readings[0].id, reading }],
  });
  await call(exportCommand, { target: "export", account: peerToken, status: 403 });
  report.compiledOwnerAuthWritesAndExportPassed = true;

  stage("manual_hold_and_fresh_release");
  const prepared = JSON.parse(
    await sql(`SELECT winesnap_dev11_control.guarded_command('${owner.id}','{"action":"read"}');`),
  );
  assert.equal(prepared.status, 200);
  assert.match(prepared.stamp, /^[a-f0-9-]{36}$/);
  assert.match(prepared.expiresAt, /^[0-9:T+Z.-]+$/);
  const confirmPrepared = () =>
    sql(`SELECT winesnap_dev11_control.guarded_confirm('${owner.id}',
      '${prepared.stamp}','${prepared.expiresAt}');`);
  assert.equal(await confirmPrepared(), "t");
  assert.equal(await operator.setAccessHold(true), true);
  const held = await call({ action: "read" });
  assert.equal(held.maintenancePaused, true);
  assert.deepEqual([held.state.goal, held.state.readings, held.validUntil], [null, [], null]);
  await call(exportCommand, { target: "export", status: 403 });
  await call(add, { status: 403 });
  assert.equal(await confirmPrepared(), "f");
  await healthyTick();
  assert.equal((await call({ action: "read" })).maintenancePaused, true);
  const interrupted = await operator.begin();
  assert.ok(interrupted);
  assert.equal(await operator.setAccessHold(true), true);
  assert.equal(await operator.setAccessHold(false), true);
  assert.equal(await operator.pass(interrupted), false);
  assert.equal((await call({ action: "read" })).maintenancePaused, true);
  await healthyTick();
  assert.equal(await confirmPrepared(), "f");
  assert.deepEqual(await command({ action: "read" }), state);
  report.manualHoldAndFreshReleasePassed = true;

  const expireMaintenance = () =>
    sql(
      "UPDATE winesnap_dev11_control.maintenance SET checked_at = clock_timestamp() - interval '76 minutes';",
    );
  if (protectedExport) {
    stage("compiled_export_through_windows_bridge");
    await verifyCompiledProtectedExport(runtime, {
      token,
      peerToken,
      input: exportCommand,
      snapshot: exported,
      expireMaintenance,
    });
  } else await expireMaintenance();
  stage("compiled_runtime_stale_and_withdrawal");
  const stale = await call({ action: "read" });
  assert.equal(stale.maintenancePaused, true);
  assert.deepEqual([stale.state.goal, stale.state.readings, stale.validUntil], [null, [], null]);
  await call(exportCommand, { target: "export", status: 403 });
  await call(add, { status: 403 });
  report.staleRuntimeRedactedPassed = true;
  await healthyTick();
  assert.equal(await operator.setAccessHold(true), true);
  state = await command({
    action: "disable",
    feature: "readings",
    revision: state.readingsChoice.revision,
  });
  assert.equal(state.readingsChoice.enabled, false);
  assert.equal(state.goalChoice.enabled, true);
  assert.equal(await sql("SELECT count(*) FROM winesnap_dev11_data.reading;"), "0");
  assert.equal(await sql("SELECT count(*) FROM winesnap_dev11_data.goal;"), "1");
  report.withdrawalDuringManualHoldPassed = true;
}

try {
  await accept();
  report.completed = true;
} catch (error) {
  report.failure = error instanceof Error ? error.name : "unknown";
  if (typeof error?.actual === "number") report.actual = error.actual;
  if (typeof error?.expected === "number") report.expected = error.expected;
  process.exitCode = 1;
} finally {
  report.cleanupCompleted = await backend.close().catch(() => false);
  if (!report.cleanupCompleted) process.exitCode = 1;
  console.log(JSON.stringify(report, null, 2));
}
