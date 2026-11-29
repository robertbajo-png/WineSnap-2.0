import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { isolatedPlanningBackend } from "./lib/isolated-planning-backend.mjs";
import { finishOwnedInput } from "./lib/owned-process-input.mjs";
import { createOwnedJournalOperator } from "./lib/owned-private-journal-operator.mjs";
import { createPinnedJournalExecutor } from "./lib/owned-private-journal-psql.mjs";

const [revision, manifestSha256] = process.argv.slice(2);
assert.ok(
  process.platform === "win32" &&
    (process.argv.length === 2 ||
      (process.argv.length === 4 &&
        /^[a-f0-9]{40}$/.test(revision) &&
        /^[a-f0-9]{64}$/.test(manifestSha256))),
);
const bundleArgs = revision ? ["-BundleRevision", revision, "-ManifestSha256", manifestSha256] : [];
const report = {
  synthetic: true,
  installedAppTouched: false,
  productionTouched: false,
  taskRegistered: false,
  completed: false,
  phase: "source_runner_refusal",
};
const backend = isolatedPlanningBackend(report, { meals: true, privateJournal: true });
const sql = backend.journalFixtureSql;
const fixture = randomBytes(16).toString("hex");
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(path|pathext|systemroot|windir|appdata|localappdata|userprofile|temp|tmp|onedrive|onedriveconsumer|onedrivecommercial|psmodulepath)$/i.test(
      key,
    ),
  ),
);

function run(script, args, data) {
  return new Promise((resolve) => {
    const path = fileURLToPath(new URL(script, import.meta.url));
    const child = execFile(
      "pwsh.exe",
      ["-NoProfile", "-NonInteractive", "-File", path, ...args],
      { env, timeout: 250_000, maxBuffer: 16 * 1024, windowsHide: true },
      (error, stdout) => resolve({ code: error ? error.code : 0, stdout }),
    );
    finishOwnedInput(child.stdin, data ? JSON.stringify(data) + "\n" : undefined);
  });
}

async function invoke(action, data, expected = 0) {
  const response = await run(
    "./check-owned-private-journal-job.ps1",
    ["-Action", action, "-Fixture", fixture, ...bundleArgs],
    data,
  );
  let value;
  try {
    value = JSON.parse(response.stdout);
  } catch {
    throw new Error("Private job fixture report missing");
  }
  if (value?.completed !== true || response.code !== expected) {
    if (typeof value?.phase === "string" && /^[a-z_]+$/.test(value.phase))
      report.fixturePhase = value.phase;
    if (Array.isArray(value?.failureFrames) && value.failureFrames.every(Number.isSafeInteger))
      report.fixtureFailureLines = value.failureFrames;
    throw new Error("Private job fixture did not complete");
  }
  if (revision && action === "Tick") assert.equal(value.stagedWorkerVerified, true);
  return value;
}

let initialized = false;
try {
  const refusal = await run("./run-owned-private-journal-job.ps1", []);
  assert.ok(refusal.code === 1 && !refusal.stdout.trim());
  report.checkoutEntryRefused = true;

  await backend.boot();
  report.phase = "seed_disposable_journal";
  const owner = await backend.createAccount("owner");
  assert.ok(/^[a-f0-9-]{36}$/.test(owner.id));
  const source = (name) =>
    readFile(new URL("../config/owned-windows/" + name, import.meta.url), "utf8");
  await sql((await source("dev11.sql")) + "\n" + (await source("dev11-operations.sql")));
  await sql(`INSERT INTO winesnap_dev11_control.installation DEFAULT VALUES;
    INSERT INTO winesnap_dev11_control.account(owner,goal_consent_at,goal_notice,goal_saved,readings_consent_at,readings_notice)
      VALUES ('${owner.id}', clock_timestamp(),1,true,clock_timestamp(),1);
    INSERT INTO winesnap_dev11_data.goal VALUES ('${owner.id}','meal','42');
    INSERT INTO winesnap_dev11_control.reading_permit(owner,id,expires_at)
      VALUES ('${owner.id}',gen_random_uuid(),clock_timestamp() - interval '1 second');
    INSERT INTO winesnap_dev11_data.reading
      SELECT owner,id,'2026-01-01T00:00:00Z'::timestamptz,
        '{"method":"blood","unit":"mmol/L","value":"1.23","at":"2026-01-01T00:00:00Z"}'::jsonb
      FROM winesnap_dev11_control.reading_permit;`);
  const ready = async () =>
    (await sql("SELECT winesnap_dev11_control.maintenance_deadline() IS NOT NULL;")) === "t";
  assert.equal(await ready(), false);
  const pin = backend.journalJobPin(
    await sql("SELECT identity FROM winesnap_dev11_control.installation;"),
  );
  const operator = createOwnedJournalOperator({
    ...pin,
    execute: createPinnedJournalExecutor(pin, { isolated: true }),
  });
  report.phase = "decline_wrong_pinned_image";
  await assert.rejects(
    createPinnedJournalExecutor(
      { ...pin, image: "sha256:" + "0".repeat(64) },
      { isolated: true },
    )("SELECT 1;"),
  );
  report.wrongImageRefused = true;

  report.phase = "isolated_task_definition";
  initialized = true;
  assert.equal(
    (await invoke("Setup", { node: process.execPath, pin })).nativeTaskDefinitionVerified,
    true,
  );
  report.nativeTaskDefinitionVerified = true;
  report.phase = "first_scheduled_run";
  const first = (await invoke("Tick")).tick;
  assert.ok(
    first.completed && first.healthPublished && first.archiveWritten && first.prunedReadings === 1,
  );
  assert.equal(await ready(), false);
  assert.equal(await sql("SELECT count(*) FROM winesnap_dev11_data.reading;"), "0");
  report.firstPruneArchiveAndHealthPassed = true;
  report.jobCannotReleaseDefaultHold = true;

  report.phase = "explicit_release_requires_fresh_job";
  assert.equal(await operator.setAccessHold(false), true);
  assert.equal(await ready(), false);
  const released = (await invoke("Tick")).tick;
  assert.ok(released.completed && released.healthPublished && !released.archiveWritten);
  assert.equal(await ready(), true);
  report.freshJobAfterExplicitReleasePassed = true;

  report.phase = "failed_run_and_early_restart";
  await invoke("HideAnchor");
  const failed = (await invoke("Tick", undefined, 1)).tick;
  assert.ok(!failed.completed && !failed.healthPublished && failed.phase === "vault");
  assert.equal(await ready(), false);
  assert.equal(
    await sql("SELECT attempt IS NOT NULL FROM winesnap_dev11_control.maintenance;"),
    "t",
  );
  await invoke("ReturnAnchor");
  const early = (await invoke("Tick", undefined, 1)).tick;
  assert.ok(!early.completed && !early.healthPublished && early.phase === "expire_readings");
  assert.equal(await ready(), false);
  report.failedAndEarlyRestartStayedClosed = true;

  report.phase = "simulated_retry_after_lease";
  await sql(
    "UPDATE winesnap_dev11_control.maintenance SET started_at = clock_timestamp() - interval '6 minutes';",
  );
  const restored = (await invoke("Tick")).tick;
  assert.ok(restored.completed && restored.healthPublished && !restored.archiveWritten);
  assert.equal(await ready(), true);
  report.freshProcessRetryWithoutDuplicateArchivePassed = true;
  report.stagedWorkerUsedInAllTicks = Boolean(revision);
  report.completed = true;
} catch (error) {
  report.failure = error instanceof Error ? error.name : "Unknown";
  process.exitCode = 1;
} finally {
  report.windowsFixtureRemoved =
    !initialized || (await invoke("Cleanup").catch(() => null))?.fixtureRemoved === true;
  report.databaseCleanupCompleted = await backend.close();
  if (!report.windowsFixtureRemoved || !report.databaseCleanupCompleted) process.exitCode = 1;
  console.log(JSON.stringify(report, null, 2));
}
