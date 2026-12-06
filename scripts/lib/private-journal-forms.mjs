import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { versionSchema } from "../../src/features/kitchen/domain.ts";
import { confirmedCarbsPerPortion, estimateRecipe } from "../../src/features/nutrition/domain.ts";
import { privateJournalExportName } from "./owned-private-journal-export.mjs";
import { createPlanningDatabaseFixture } from "./planning-database-browser.mjs";
import { openPrivateJournalFormsScratch } from "./private-journal-export-fixture.mjs";
import {
  createPrivateJournalFormsSession,
  privateJournalFormsFrames,
  watchPrivateJournalFormsAccount,
} from "./private-journal-forms-session.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const worker = fileURLToPath(new URL("../check-owned-native-journal-forms.ps1", import.meta.url));
const pwsh = join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
);
const pageOrigin = "http://127.0.0.1:5291";

async function runForms(session, launch, temp, runtimeDigest, report, { account, ready } = {}) {
  account?.throwIfAborted();
  report.formsPhase = "launch";
  const exerciseLauncherExit = launch.step === "parent_exit" || account !== undefined;
  const diagnosticMarker = ["diagnostics_idle", "diagnostics_reply"].includes(launch.step)
    ? join(temp, "diagnostic-readback-unavailable.test")
    : undefined;
  const args = ["-NoProfile", "-NonInteractive", "-STA", "-File", worker];
  if (exerciseLauncherExit) args.push("-LaunchExitProbe");
  const child = spawn(pwsh, args, {
    cwd: temp,
    windowsHide: true,
    timeout: 125_000,
    stdio: ["pipe", "pipe", "ignore"],
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([name]) =>
          /^(appdata|localappdata|onedrive|onedriveconsumer|onedrivecommercial|systemroot|userprofile|windir)$/i.test(
            name,
          ),
        ),
      ),
      TEMP: temp,
      TMP: temp,
      DOTNET_EnableDiagnostics: "0",
      POWERSHELL_TELEMETRY_OPTOUT: "1",
      WINESNAP_FORMS_RUNTIME_SHA256: runtimeDigest,
    },
  });
  const completion = new Promise((resolve) => child.once("close", resolve));
  let exitSignal;
  child.once("exit", (_code, signal) => {
    exitSignal = signal;
    session.close();
  });
  child.once("error", session.close);
  child.stdin.on("error", session.close);
  const send = (frame) =>
    new Promise((resolve, reject) =>
      child.stdin.write(JSON.stringify(frame) + "\n", (error) =>
        error ? reject(error) : resolve(),
      ),
    );
  let result;
  let code;
  let waitingForExit = false;
  let requestedLauncherExit = false;
  let suppressedReplies = 0;
  let preparedBeforeDiagnosticLoss = false;
  let exitTimeout;
  function stopLauncher() {
    if (requestedLauncherExit) return;
    requestedLauncherExit = true;
    report.formsPhase = "launcher_exit_requested";
    session.close();
    if (!child.kill()) {
      child.stdout.destroy(new Error("Unable to stop the disposable launcher"));
      return;
    }
    exitTimeout = setTimeout(
      () => child.stdout.destroy(new Error("Forms launcher-exit report timed out")),
      9000,
    ).unref();
  }
  account?.addEventListener("abort", stopLauncher, { once: true });
  try {
    await send(launch);
    for await (const frame of privateJournalFormsFrames(child.stdout)) {
      assert.ok(!result, "Unexpected Forms message after report");
      if (frame?.kind === "parent_exit_ready") {
        assert.ok(exerciseLauncherExit && !waitingForExit && Object.keys(frame).length === 1);
        waitingForExit = true;
        if (account) await ready();
        else stopLauncher();
      } else if (frame?.kind === "result") {
        assert.ok(
          Object.keys(frame).length === 2 && frame.report && typeof frame.report === "object",
        );
        result = frame.report;
        session.close();
        child.stdin.end();
      } else {
        let reply;
        try {
          reply = await session.respond(frame);
        } catch (error) {
          if (!account?.aborted || !requestedLauncherExit) throw error;
        }
        if (account?.aborted) suppressedReplies++;
        else {
          if (launch.step === "diagnostics_reply" && frame.seq === 2) {
            assert.equal(frame.path, "journal");
            assert.deepEqual(frame.body, { action: "read" });
            assert.ok(
              reply?.status === 200 && reply.body.state.goal && reply.body.state.readings.length,
            );
            await writeFile(diagnosticMarker, "synthetic failure", { flag: "wx" });
            preparedBeforeDiagnosticLoss = true;
          }
          await send(reply);
        }
      }
    }
    code = await completion;
  } finally {
    account?.removeEventListener("abort", stopLauncher);
    clearTimeout(exitTimeout);
    session.close();
    child.stdin.destroy();
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await completion;
    if (diagnosticMarker)
      await unlink(diagnosticMarker).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
  }
  if (launch.step === "diagnostics_reply") assert.equal(preparedBeforeDiagnosticLoss, true);
  assert.ok(result, "Viewer fixture report unavailable");
  report.formsPhase = /^[a-z_]{1,60}$/.test(result.phase ?? "") ? result.phase : "unknown";
  if (
    (!result.completed || (!exerciseLauncherExit && code !== 0)) &&
    /^0x[0-9a-f]{8}$/i.test(result.failureCode ?? "")
  ) {
    report.formsFailureCode = result.failureCode;
    if (
      /^(?:check-)?owned-native-journal-forms(?:-journey)?\.ps1:\d{1,4}$/.test(
        result.failureSite ?? "",
      )
    )
      report.formsFailureSite = result.failureSite;
  }
  if (exerciseLauncherExit) {
    assert.ok(waitingForExit && requestedLauncherExit && exitSignal === "SIGTERM" && code === null);
    assert.equal(result.clearedAndClosedAfterLauncherExit, true);
    assert.equal(suppressedReplies, launch.step === "switch_account" ? 1 : 0);
  } else {
    assert.equal(code, 0);
  }
  for (const key of [
    "synthetic",
    "completed",
    "detachedConsoleWithPipes",
    "nativeFormsControls",
    "werHostRestricted",
    "noChildRendererObserved",
    "formsLauncherHandleBound",
  ])
    assert.equal(result[key], true);
  assert.equal(result.realUseQualified, false);
  for (const key of ["portionEstimate", "comparisonVerdict", "goal", "readings"])
    assert.ok(!Object.hasOwn(result, key));
  if (result.detachedSystemConsoleHelperObserved === true)
    report.formsDetachedSystemConsoleHelperObserved = true;
  return result;
}

async function verifyFormsAccountScope({ backend, owner, peer, verifyViewer, post, show, report }) {
  const origin = "http://winesnap-forms-auth.invalid";
  const { auth } = createClient(origin, backend.anon, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const target = new URL(request.url);
        const route = target.pathname + target.search;
        assert.ok(target.origin === origin && request.method === "POST");
        assert.ok(
          ["/auth/v1/token?grant_type=password", "/auth/v1/logout?scope=local"].includes(route),
        );
        return backend.request("auth", route.slice("/auth/v1".length), {
          method: request.method,
          headers: Object.fromEntries(request.headers),
          body: request.body ? await request.text() : undefined,
        });
      },
    },
  });
  const watched = watchPrivateJournalFormsAccount({ auth, owner: owner.id, verify: verifyViewer });
  async function login({ email, password, id }) {
    const { data, error } = await auth.signInWithPassword({ email, password });
    assert.ok(!error && data.user?.id === id && data.session);
  }
  async function logout() {
    const { error } = await auth.signOut({ scope: "local" });
    assert.ok(!error);
  }
  try {
    assert.equal(await watched.open(post), undefined);
    await login(owner);
    const signingOut = await watched.open(post);
    assert.ok(signingOut);
    await show("sign_out", signingOut.session, { account: signingOut.signal, ready: logout });
    assert.ok(signingOut.signal.aborted);
    assert.equal((await auth.getSession()).data.session, null);
    assert.equal(await watched.open(post), undefined);
    report.formsActualSignOutClosedIdleView = true;

    await login(owner);
    let holdRead = false;
    let prepared = false;
    const switching = await watched.open(async (path, token, body, signal) => {
      const response = await post(path, token, body, signal);
      if (!holdRead) return response;
      assert.equal(path, "journal");
      assert.equal(body.action, "read");
      assert.equal(response.status, 200);
      const payload = await response.json();
      assert.ok(payload.state?.goal && payload.state.readings.length > 0);
      prepared = true;
      // Retain a completed synthetic reply in memory across the real account change.
      await login(peer);
      return Response.json(payload);
    });
    assert.ok(switching);
    await show("switch_account", switching.session, {
      account: switching.signal,
      ready: () => {
        holdRead = true;
      },
    });
    assert.ok(prepared && switching.signal.aborted);
    assert.ok((await auth.getSession()).data.session?.user.id === peer.id);
    assert.equal(await watched.open(post), undefined);
    report.formsActualAccountSwitchClosedViewAndDroppedLateReply = true;
    await logout();
  } finally {
    watched.close();
    await auth.dispose();
  }
}

async function prepareRecipePortion({ backend, owner, peer, report }) {
  const fixture = await createPlanningDatabaseFixture({
    backend,
    base: pageOrigin,
    origin: "http://127.0.0.1:54323",
    key: "sb_publishable_runtime_check_not_a_real_key",
    report,
    pantry: true,
    preparedAccounts: [owner, peer],
  });
  const selected = await fixture.recipe(owner, "Syntetisk receptportion");
  const alternate = await fixture.recipe(owner, "Syntetiskt alternativ", undefined, {
    name: "Syntetisk ingrediens",
    amount: 300,
  });
  const path = (id) => "/kitchen_recipe_versions?id=eq." + id + "&select=*";
  async function readVersion(record) {
    const saved = await fixture.rest(owner, path(record.id));
    assert.equal(saved.status, 200);
    const rows = await saved.json();
    assert.equal(rows.length, 1);
    const version = versionSchema.parse(rows[0]);
    assert.equal(version.id, record.id);
    assert.equal(version.revision, record.revision);
    assert.equal(version.user_id, owner.id);
    return version;
  }
  const version = await readVersion(selected);
  const otherVersion = await readVersion(alternate);
  const denied = await fixture.rest(peer, path(selected.id));
  assert.equal(denied.status, 200);
  assert.deepEqual(await denied.json(), []);
  const document = version.document;
  const estimate = estimateRecipe(
    document,
    {
      [document.ingredients[0].id]: {
        reference: {
          id: "synthetic-only",
          name: "Syntetiskt underlag",
          form: "as_sold",
          convention: "US",
          carbs: 48.125,
          fiber: 5,
          protein: null,
          fat: null,
          energyKcal: null,
          source: { kind: "label", label: "Syntetisk etikett" },
        },
        grams: document.ingredients[0].amount,
        weighedForm: "as_sold",
        confirmed: true,
      },
    },
    document.servings,
  );
  const expectedPortion = confirmedCarbsPerPortion(estimate);
  const missingPortion = confirmedCarbsPerPortion(estimateRecipe(document, {}, document.servings));
  assert.equal(expectedPortion, 43.125);
  assert.equal(missingPortion, null);
  report.formsRecipeOwnerAndPortionVerified = true;
  const { selectFixturePortion } = await import("./private-journal-portion-browser.mjs");
  const portionEstimate = await selectFixturePortion([version, otherVersion]);
  assert.equal(portionEstimate, expectedPortion);
  report.formsRecipeSelectionAndScalarHandoffVerified = true;
  return {
    portionEstimate,
    missingPortion,
    async verifyOrdinaryExport() {
      const response = await fixture.exportAccount(owner, (key) =>
        key === "KITCHEN_CORE_ENABLED" ? "true" : undefined,
      );
      assert.equal(response.status, 200);
      const exported = await response.json();
      assert.equal(exported.account.id, owner.id);
      assert.deepEqual(
        exported.tables.kitchen_recipe_versions.map(({ id }) => id).sort(),
        [selected.id, alternate.id].sort(),
      );
      const pending = [exported];
      while (pending.length) {
        const value = pending.pop();
        assert.ok(
          ![43.125, "43.125", "43,125"].includes(value),
          "Private value in ordinary export",
        );
        if (!value || typeof value !== "object") continue;
        for (const [key, nested] of Object.entries(value)) {
          assert.doesNotMatch(
            key,
            /^(?:winesnap_dev11_.*|winesnap_native_erasure.*|readings?|goal|readingsChoice|goalChoice|portionEstimate|comparisonVerdict)$/i,
          );
          pending.push(nested);
        }
      }
    },
  };
}

export async function verifyPrivateJournalForms({
  backend,
  owner,
  peer,
  ordinaryToken,
  verifyViewer,
  verifyWrongInstallation,
  post,
  exports,
  priorExport,
  hold,
  report,
}) {
  assert.equal(process.platform, "win32");
  const open = (authorize, mode = "journal", transport = post) =>
    createPrivateJournalFormsSession({
      authorize,
      mode,
      post: (path, body, signal) => transport(path, owner.token, body, signal),
    });
  assert.equal(await open(() => verifyViewer(peer.token)), undefined);
  assert.equal(await open(() => verifyViewer(ordinaryToken)), undefined);
  assert.equal(await open(() => verifyWrongInstallation(owner.token)), undefined);
  assert.equal(await open((mode) => verifyViewer(owner.token, mode), "erasure-status"), undefined);
  report.formsPeerUnmarkedAndWrongInstallationDeniedBeforeLaunch = true;
  const recipe = await prepareRecipePortion({ backend, owner, peer, report });
  const scratch = await openPrivateJournalFormsScratch(join(root, "dist"));
  try {
    const runtimeDigest = createHash("sha256")
      .update(await readFile(pwsh))
      .digest("hex");
    async function show(step, session, options, portionEstimate = recipe.portionEstimate) {
      try {
        const launch = session.launch(step, portionEstimate);
        report.formsStep = step;
        console.log(`DEV11 Windows Forms ${step}`);
        return await runForms(session, launch, scratch.directory, runtimeDigest, report, options);
      } finally {
        session.close();
      }
    }
    async function run(step, portionEstimate = recipe.portionEstimate) {
      const session = await open(() => verifyViewer(owner.token));
      assert.ok(session, "Owner and installation are not active");
      return show(step, session, undefined, portionEstimate);
    }

    const ownerView = await run("owner");
    for (const key of [
      "independentChoices",
      "invalidReadingDenied",
      "methodsSeparated",
      "editAndDeletePassed",
      "compactAndWideControlsFit",
      "expiryClearedView",
      "exportReceiptOnly",
      "portionComparisonPassed",
    ])
      assert.equal(ownerView[key], true);
    assert.match(ownerView.exportReceipt, privateJournalExportName);
    const exported = await exports.read(ownerView.exportReceipt, { priorFile: priorExport });
    assert.deepEqual(Object.keys(exported).sort(), ["goal", "readings", "version"]);
    assert.equal(exported.version, 1);
    assert.deepEqual(exported.goal, { grams: "43.125", period: "meal" });
    assert.deepEqual(
      exported.readings.map(({ reading }) => [reading.method, reading.unit, reading.value]).sort(),
      [
        ["blood", "mmol/L", "6.381"],
        ["breath", "ppm", "411.301"],
        ["urine", "category", "trace"],
      ],
    );
    assert.ok(exported.readings.every(({ reading }) => Number.isFinite(Date.parse(reading.at))));
    report.formsOwnerJourneyAndProtectedExport = true;
    const unavailable = await run("without_estimate", recipe.missingPortion);
    assert.equal(unavailable.missingPortionDidNotCompare, true);
    await recipe.verifyOrdinaryExport();
    report.formsPortionComparisonStayedPrivate = true;
    const idleDiagnostics = await run("diagnostics_idle");
    assert.equal(idleDiagnostics.clearedAndClosedOnDiagnosticLoss, true);
    report.formsIdleClearedAndClosedOnDiagnosticLoss = true;
    const delayedDiagnostics = await run("diagnostics_reply");
    assert.equal(delayedDiagnostics.clearedAndClosedOnDiagnosticLoss, true);
    assert.equal(delayedDiagnostics.lateReplyNotAppliedAfterDiagnosticLoss, true);
    report.formsPreparedReplyNotAppliedAfterDiagnosticLoss = true;
    await run("parent_exit");
    report.formsStoppedAndClearedOnParentExit = true;
    await verifyFormsAccountScope({ backend, owner, peer, verifyViewer, post, show, report });
    hold();
    let withdrawalAttempts = 0;
    let deletionAttempts = 0;
    const dropped = new Set();
    const recovering = await createPrivateJournalFormsSession({
      authorize: () => verifyViewer(owner.token),
      async post(path, body, signal) {
        const withdrawal =
          path === "journal" && body.action === "disable" && body.feature === "readings";
        const deletion = path === "account-erasure" && body.action === "delete_account";
        if (withdrawal) assert.equal(++withdrawalAttempts, 1);
        if (deletion) assert.equal(++deletionAttempts, 1);
        const response = await post(path, owner.token, body, signal);
        if (withdrawal) {
          assert.equal(response.status, 200);
          const result = await response.json();
          assert.equal(result.maintenancePaused, true);
          assert.equal(result.state.readingsChoice.enabled, false);
          dropped.add("withdrawal");
        } else if (deletion) {
          assert.equal(response.status, 202);
          assert.deepEqual(await response.json(), { complete: false, queued: true });
          dropped.add("deletion");
        } else {
          return response;
        }
        // The durable action succeeded. Only the authenticated viewer reply is lost.
        throw new Error("Synthetic interrupted Forms reply");
      },
    });
    assert.ok(recovering);
    const held = await show("held", recovering);
    assert.deepEqual([...dropped], ["withdrawal", "deletion"]);
    assert.equal(withdrawalAttempts, 1);
    assert.equal(deletionAttempts, 1);
    assert.equal(held.withdrawalWhileHeld, true);
    assert.equal(held.erasureReceiptConfirmed, true);
    assert.equal(held.comparisonHiddenWhileHeld, true);
    assert.equal(held.withdrawalReconciledWithoutReplay, true);
    assert.equal(held.erasureReconciledWithoutReplay, true);
    report.formsHeldWithdrawalAndErasureQueued = true;
    report.formsLostRightsRepliesReconciledWithoutReplay = true;

    // The full viewer exited. A new process gets only receipt status for the same live session.
    assert.equal(await open(() => verifyViewer(owner.token)), undefined);
    for (const token of [peer.token, ordinaryToken])
      assert.equal(await open((mode) => verifyViewer(token, mode), "erasure-status"), undefined);
    assert.equal(
      await open((mode) => verifyWrongInstallation(owner.token, mode), "erasure-status"),
      undefined,
    );
    let statusRequests = 0;
    const reopened = await open(
      (mode) => verifyViewer(owner.token, mode),
      "erasure-status",
      (path, token, body, signal) => {
        assert.equal(++statusRequests, 1);
        assert.equal(path, "account-erasure");
        assert.deepEqual(body, { action: "check_delete_account" });
        return post(path, token, body, signal);
      },
    );
    assert.ok(reopened);
    const status = await show("erasure_status", reopened, undefined, null);
    assert.equal(status.reopenedWithReceiptOnly, true);
    assert.equal(statusRequests, 1);
    report.formsReopenedDurableErasureReceiptWithoutJournalAccess = true;
    report.formsParentOnlyAuthenticationPassed = true;
    report.formsVerifiedWerOwnProcessWithoutObservedChildRenderer = true;
    report.isolatedFormsPassed = true;
  } finally {
    await scratch.close();
    report.formsScratchCleaned = true;
  }
}
