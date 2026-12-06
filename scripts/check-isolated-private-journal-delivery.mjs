import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { isolatedPlanningBackend } from "./lib/isolated-planning-backend.mjs";
import { mealPhotoWebLabel } from "./lib/owned-meal-photo-delivery.mjs";
import {
  deliverDormantJournal,
  inspectJournalDeliveryState,
  journalDeliveryLabel,
  journalDeliveryTransition,
  journalExportPriorWebImage,
  journalInstallationTransaction,
  journalLabelKey,
  journalPriorWebImage,
  rehearseNativeDormantCandidate,
} from "./lib/owned-private-journal-delivery.mjs";
import {
  nativeDormantBuildLabel,
  nativeDormantLabel,
  nativeDormantSourceLabel,
  nativeDormantStartup,
  nativeJournalUnboundQuery,
} from "./lib/owned-native-journal-dormant.mjs";
import { fileURLToPath } from "node:url";
import {
  assertOrdinaryJournalFree,
  ordinaryJournalExclusions,
} from "./lib/owned-dev11-archive.mjs";
import {
  isolatedNativeDormantPair,
  journalCandidateStartup,
} from "./lib/private-journal-dormant-candidate.mjs";

assert.equal(process.platform, "win32");
const mode = process.argv[2];
const pair = isolatedNativeDormantPair(mode);
assert.ok(
  process.argv.length <= 3 &&
    (pair || [undefined, "--ordinary-recovery-only", "--protected-export"].includes(mode)),
);
const archiveOnly = mode === "--ordinary-recovery-only";
const nativeDormant = Boolean(pair);
const refresh = mode === "--protected-export" || nativeDormant;
const base = refresh ? journalExportPriorWebImage : journalPriorWebImage;
const transition = journalDeliveryTransition(base, nativeDormant);
const { priorLabel, mayCreateSchema } = transition;
const webRevision = pair?.revision ?? transition.webRevision;
const report = {
  checkedAt: new Date().toISOString(),
  synthetic: true,
  installedAppTouched: false,
  productionTouched: false,
  hostedTestTouched: false,
  externalAiCalled: false,
  completed: false,
  cleanupCompleted: false,
  phase: "boot",
};
const backend = isolatedPlanningBackend(report, {
  meals: true,
  mealPhotos: true,
  privateJournal: true,
});
const root = new URL("../", import.meta.url);
const checkPackage = (marker) => pair.verify(fileURLToPath(root), marker);
const startup = (web, verifyPackage) =>
  pair && web.Config.Labels[nativeDormantLabel] !== undefined
    ? journalCandidateStartup(web, verifyPackage, pair.labels)
    : nativeDormantStartup(web, verifyPackage);
const sql = backend.journalFixtureSql;
const stage = (phase) => {
  report.phase = phase;
  console.log("DEV11 " + phase);
};
async function signIn(account) {
  const response = await backend.request("auth", "/token?grant_type=password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.user.id, account.id);
  assert.ok(typeof session.access_token === "string");
  return session.access_token;
}

async function rehearse() {
  await backend.boot();
  assert.equal(report.isolatedMigrationsApplied, 42);
  stage("verify_image_ids_and_baseline");
  const fixture = backend.journalDeliveryFixture(base, nativeDormant, pair?.revision);
  report.appSource = webRevision;
  report.refreshOfDormantInstallation = refresh;
  const sources = [];
  const migrations = new URL("supabase/migrations/", root);
  for (const name of (await readdir(migrations)).filter((file) => file.endsWith(".sql")).sort())
    sources.push({ name, source: await readFile(new URL(name, migrations), "utf8") });
  const source = await readFile(new URL("config/owned-windows/dev11.sql", root), "utf8");
  const assess = async () => {
    const state = await inspectJournalDeliveryState({
      sources,
      sql,
      installation: fixture.installation,
    });
    return nativeDormant
      ? { ...state, nativeUnbound: (await sql(nativeJournalUnboundQuery)) === "t" }
      : state;
  };
  const baseline = await assess();
  assert.equal(baseline.schema, "absent");
  const ordinary = await fixture.services();
  const owner = await backend.createAccount("owner");
  const peer = await backend.createAccount("peer");
  const ownerToken = await signIn(owner);
  const peerToken = await signIn(peer);
  const auth = (token) => ({
    authorization: "Bearer " + token,
    "content-type": "application/json",
  });
  const wines = "/wines?select=wine_name&order=wine_name.asc";
  const save = async (name) => {
    const response = await backend.request("rest", "/wines", {
      method: "POST",
      headers: auth(ownerToken),
      body: JSON.stringify({ user_id: owner.id, wine_name: name, is_public: false }),
    });
    assert.equal(response.status, 201);
  };
  const checkData = async (names) => {
    const list = async (token) => {
      const response = await backend.request("rest", wines, { headers: auth(token) });
      assert.equal(response.status, 200);
      return (await response.json()).map(({ wine_name }) => wine_name);
    };
    assert.deepEqual(await list(ownerToken), names);
    assert.deepEqual(await list(peerToken), []);
  };
  await save("A synthetic before update");
  await checkData(["A synthetic before update"]);
  if (archiveOnly) {
    stage("install_empty_schema_for_ordinary_recovery");
    await sql(journalInstallationTransaction(source, fixture.installation, baseline.ledger));
    assert.equal((await assess()).schema, "dormant");
    stage("restore_ordinary_archive_without_private_schemas");
    report.ordinaryRelationsRestored = await fixture.restoreOrdinaryJournalArchive(owner.id);
    report.ordinaryRestoreWithoutPrivateSchemas = true;
    report.ordinaryAccountErasureAfterRestore = true;
    return;
  }

  const { prior, candidate } = await fixture.images();
  assert.notEqual(prior, candidate);
  report.previousImage = prior;
  report.syntheticCandidateImage = candidate;

  let retained,
    tagged = prior,
    recovery,
    applied = 0,
    candidateStarts = 0;
  const verifyBackend = async () => {
    assert.deepEqual(await fixture.services(), ordinary);
    assert.deepEqual((await assess()).ledger, baseline.ledger);
  };
  const verifyWeb = async (id, label) => {
    const web = await fixture.readWeb();
    assert.equal(web.Image, id);
    assert.equal(web.Config.Labels[journalLabelKey], label);
    assert.equal(
      web.Config.Labels[nativeDormantLabel],
      pair && id === candidate ? pair.labels[nativeDormantLabel] : undefined,
    );
    assert.equal(
      web.Config.Labels[nativeDormantSourceLabel],
      nativeDormant && id === candidate ? webRevision : undefined,
    );
    assert.equal(web.Config.Labels["winesnap.meal-photo"], mealPhotoWebLabel);
    assert.equal(web.Config.Labels[nativeDormantBuildLabel], undefined);
    assert.equal(web.HostConfig.NetworkMode, "none");
    assert.ok(!web.Config.Env.some((entry) => entry.startsWith("WINESNAP_OWNED_DEV11_")));
    if (label === journalDeliveryLabel) await fixture.verifyGuardedRuntime(id);
    assert.equal((await backend.requestWeb("/api/health")).status, 200);
    assert.equal((await backend.requestWeb("/kitchen")).status, 200);
    assert.equal(
      (await backend.requestWeb("/api/meal-photo?id=11111111-1111-4111-8111-111111111111")).status,
      401,
    );
    for (const path of ["/api/dev11/journal", "/api/dev11/export"]) {
      const response = await backend.requestWeb(path, "POST");
      assert.equal(response.status, 404);
      if (label) {
        assert.match(response.headers["cache-control"], /no-store/);
        assert.deepEqual(JSON.parse(response.body), { error: "private_journal_unavailable" });
      }
    }
    if (nativeDormant) {
      assert.equal((await backend.requestWeb("/api/dev11/account-erasure", "POST")).status, 404);
      assert.equal(
        await startup(web, checkPackage),
        id === candidate ? "bundle_verified_dormant" : undefined,
      );
    }
  };
  const originalId = await fixture.startWeb(prior, priorLabel);
  await verifyWeb(prior, priorLabel);
  const runner = async (mode) => {
    const options = {
      previous: await fixture.readWeb(),
      nativeDormant,
      async guard({ retained: required }) {
        assert.equal(tagged, prior);
        if (required) assert.equal(retained, prior);
        await verifyBackend();
        if (nativeDormant) await checkPackage();
        const state = await assess();
        if (state.schema !== "absent" || !mayCreateSchema) return state;
        return {
          ...state,
          transaction: journalInstallationTransaction(source, fixture.installation, state.ledger),
        };
      },
      build: async () => candidate,
      async readCandidateImage(id) {
        const image = await fixture.readCandidateImage(id);
        const { Labels: labels, Env: env } = image.Config;
        if (mode === "source_mismatch_before_switch")
          image.Config.Labels = { ...labels, [nativeDormantSourceLabel]: "a".repeat(40) };
        if (mode === "manifest_mismatch_before_switch")
          image.Config.Labels = { ...labels, [nativeDormantLabel]: "b".repeat(64) };
        if (mode === "owned_label_on_rehearsal")
          image.Config.Labels = { ...labels, [nativeDormantBuildLabel]: "owned" };
        if (mode === "witness_before_switch")
          image.Config.Env = [...env, "WINESNAP_NATIVE_HOST_WITNESS_ROOT=synthetic-fixture"];
        return image;
      },
      async retain(id) {
        retained = id;
      },
      async apply(transaction) {
        applied++;
        if (mode === "ddl_failure")
          await sql(transaction.replace(/COMMIT;$/, "SELECT 1/0; COMMIT;"));
        else await sql(transaction);
      },
      assess,
      verifyBackend,
      async readWeb() {
        const web = await fixture.readWeb();
        if (web?.Image !== candidate) return web;
        if (mode === "source_mismatch")
          web.Config.Labels[nativeDormantSourceLabel] = "a".repeat(40);
        if (mode === "activation_after_switch")
          web.Config.Env.push("VITE_OWNED_NATIVE_ERASURE_ENABLED=true");
        return web;
      },
      removeWeb: fixture.removeWeb,
      startWeb(id, label) {
        if (id === candidate) candidateStarts++;
        return fixture.startWeb(id, label);
      },
      async verifyWeb(id, label) {
        await verifyWeb(id, label);
        if (mode === "web_failure" && id === candidate) {
          await save("B synthetic during update");
          throw new Error("injected_candidate_failure");
        }
      },
      async tagWeb(id) {
        tagged = id;
      },
      stage,
      recovery(state) {
        recovery = state;
      },
    };
    return pair && !["owned_selection", "owned_label_on_rehearsal"].includes(mode)
      ? rehearseNativeDormantCandidate(options, pair.labels)
      : deliverDormantJournal(options);
  };

  if (refresh) {
    stage("reject_refresh_without_existing_schema");
    await assert.rejects(runner("unprepared_refresh"), /reviewed empty dormant schema/);
    assert.equal((await fixture.readWeb()).Id, originalId);
    assert.equal(retained, undefined);
    assert.equal(applied, 0);
    assert.deepEqual(await assess(), baseline);
    report.refreshRefusedMissingSchema = true;
    stage("prepare_dormant_schema_in_clone");
    await sql(journalInstallationTransaction(source, fixture.installation, baseline.ledger));
    assert.equal((await assess()).schema, "dormant");
    stage("reject_refresh_with_a_fixture_account_binding");
    assert.match(owner.id, /^[a-f0-9-]{36}$/);
    await sql(`INSERT INTO winesnap_dev11_control.account(owner) VALUES ('${owner.id}');`);
    await assert.rejects(runner("nonempty_refresh"), /Journal is not empty/);
    assert.equal((await fixture.readWeb()).Id, originalId);
    assert.equal(retained, undefined);
    assert.equal(applied, 0);
    await sql(`DELETE FROM winesnap_dev11_control.account WHERE owner = '${owner.id}';`);
    assert.equal((await assess()).schema, "dormant");
    report.refreshRefusedNonemptySchema = true;
    if (nativeDormant) {
      stage("refuse_preexisting_native_erasure_fence");
      await sql("CREATE SCHEMA winesnap_native_erasure;");
      await assert.rejects(runner("native_fence_exists"), /Native journal fence must be absent/);
      assert.equal((await fixture.readWeb()).Id, originalId);
      assert.equal(retained, undefined);
      await sql("DROP SCHEMA winesnap_native_erasure;");
      report.refusedExistingNativeFence = true;
    }
  } else {
    stage("simulate_interrupted_schema_transaction");
    await assert.rejects(runner("ddl_failure"), (error) => error.code === "22012");
    assert.equal(recovery, "previous_web_unchanged");
    assert.equal((await fixture.readWeb()).Id, originalId);
    assert.deepEqual(await assess(), baseline);
    report.interruptedDdlRolledBack = true;
  }

  if (nativeDormant) {
    const {
      Id: inspectedId,
      Config: { Labels: labels },
    } = await fixture.readCandidateImage(candidate);
    assert.equal(inspectedId, candidate);
    assert.equal(labels[nativeDormantLabel], pair.labels[nativeDormantLabel]);
    assert.equal(labels[nativeDormantSourceLabel], webRevision);
    report.syntheticCandidateManifest = labels[nativeDormantLabel];
    stage("installer_guard_refuses_rehearsal_even_with_owned_label");
    await assert.rejects(runner("owned_selection"), /refuses rehearsal images/);
    await assert.rejects(runner("owned_label_on_rehearsal"), /refuses rehearsal images/);
    report.installerGuardRefusedRehearsalEvenWithOwnedLabel = true;
    stage("reject_a_mixed_manifest_before_web_switch");
    await assert.rejects(runner("manifest_mismatch_before_switch"), /build labels do not match/);
    report.mixedManifestRefusedBeforeSwitch = true;
    stage("refuse_mismatched_candidate_before_web_switch");
    await assert.rejects(runner("source_mismatch_before_switch"), /build labels do not match/);
    assert.equal((await fixture.readWeb()).Id, originalId);
    assert.equal(retained, undefined);
    assert.equal(tagged, prior);
    assert.equal(applied, 0);
    report.sourceMismatchRefusedBeforeSwitch = true;

    stage("refuse_candidate_with_witness_settings_before_web_switch");
    await assert.rejects(runner("witness_before_switch"), /cannot accept activation settings/);
    assert.equal((await fixture.readWeb()).Id, originalId);
    assert.equal(candidateStarts, 0);
    assert.equal(retained, undefined);
    assert.equal(tagged, prior);
    assert.equal(applied, 0);
    report.witnessSettingsRefusedBeforeSwitch = true;

    stage("simulate_candidate_source_mismatch");
    await assert.rejects(runner("source_mismatch"), /web source does not match the reviewed pair/);
    assert.equal(recovery, "exact_web_fallback_verified");
    assert.equal((await fixture.readWeb()).Image, prior);
    assert.equal(tagged, prior);
    assert.equal(applied, 0);
    await checkData(["A synthetic before update"]);
    await verifyBackend();
    report.sourceMismatchRestoredPreviousImage = true;

    stage("simulate_activation_setting_after_web_switch");
    recovery = undefined;
    await assert.rejects(runner("activation_after_switch"), /cannot accept activation settings/);
    assert.equal(candidateStarts, 2);
    assert.equal(recovery, "exact_web_fallback_verified");
    assert.equal((await fixture.readWeb()).Image, prior);
    assert.equal(tagged, prior);
    assert.equal(applied, 0);
    await checkData(["A synthetic before update"]);
    await verifyBackend();
    report.activationSettingRestoredPreviousImage = true;
  }

  stage("simulate_failure_after_candidate_started");
  await assert.rejects(runner("web_failure"), /injected_candidate_failure/);
  assert.equal(recovery, "exact_web_fallback_verified");
  const fallback = await fixture.readWeb();
  assert.equal(fallback.Image, prior);
  assert.equal(fallback.Config.Labels[journalLabelKey], priorLabel);
  assert.notEqual(fallback.Id, originalId);
  assert.equal(tagged, prior);
  assert.equal((await assess()).schema, "dormant");
  await checkData(["A synthetic before update", "B synthetic during update"]);
  await verifyBackend();
  report.exactPreviousImageRebooted = true;
  report.inFlightOrdinaryDataSurvived = true;

  stage("reject_drifted_private_role");
  await sql("ALTER ROLE winesnap_dev11_api LOGIN;");
  await assert.rejects(assess(), /login or membership/);
  await sql("ALTER ROLE winesnap_dev11_api NOLOGIN;");
  assert.equal((await assess()).schema, "dormant");
  report.enabledRoleRefused = true;

  stage("retry_with_known_empty_schema");
  assert.equal(await runner("success"), candidate);
  assert.equal(tagged, candidate);
  assert.equal(applied, refresh ? 0 : 2);
  if (refresh) report.refreshAppliedNoDdl = true;
  assert.equal((await fixture.readWeb()).Config.Labels[journalLabelKey], journalDeliveryLabel);
  if (nativeDormant) {
    const web = await fixture.readWeb();
    assert.equal(await startup(web, checkPackage), "bundle_verified_dormant");
    assert.equal(
      await startup(web, async () => {
        throw new Error("synthetic missing bundle");
      }),
      "bundle_unverified_dormant",
    );
    assert.equal((await backend.requestWeb("/api/health")).status, 200);
    assert.equal((await assess()).nativeUnbound, true);
    report.nativeStartupVerifiedWithoutLaunchingPackage = true;
    report.candidateWebSourceAndPackageMatched = true;
    report.nativeFenceNotInstalled = true;
  }
  await checkData(["A synthetic before update", "B synthetic during update"]);
  await backend.checkJournalArchive(ordinaryJournalExclusions, assertOrdinaryJournalFree);
  report.dormantCandidateBooted = true;
  report.shippedRuntimeUsesOnlyGuardedJournalCalls = true;
  report.ordinaryDumpExcludedPrivateSchemas = true;
  report.migrationLedgerUnchanged = true;

  stage("rehearse_both_ingress_modes");
  await fixture.checkJournalIngress(ownerToken);
  await verifyBackend();
  report.bothIngressModesDeniedPrivatePaths = true;
  if (nativeDormant) {
    stage("restore_ordinary_archive_after_native_candidate");
    report.ordinaryRelationsRestored = await fixture.restoreOrdinaryJournalArchive(owner.id);
    report.ordinaryRestoreWithoutPrivateSchemas = true;
    report.ordinaryAccountErasureAfterRestore = true;
  }
}

try {
  await rehearse();
  report.completed = true;
} catch (error) {
  report.failure = error instanceof Error ? error.name : "unknown";
  if (typeof error?.code === "string" && /^[A-Z0-9_]{1,32}$/.test(error.code))
    report.failureCode = error.code;
  if (typeof error?.actual === "number") report.actual = error.actual;
  if (typeof error?.expected === "number") report.expected = error.expected;
} finally {
  try {
    report.cleanupCompleted = await backend.close();
  } catch {
    report.cleanupCompleted = false;
  }
}
const output = new URL("dist/private-journal-check/", root);
await mkdir(output, { recursive: true });
await writeFile(
  new URL("delivery-" + report.checkedAt.replace(/[:.]/g, "-") + ".json", output),
  JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report, null, 2));
if (!report.completed || !report.cleanupCompleted) process.exitCode = 1;
