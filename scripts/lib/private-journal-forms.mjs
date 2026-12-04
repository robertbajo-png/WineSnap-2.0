import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { versionSchema } from "../../src/features/kitchen/domain.ts";
import { confirmedCarbsPerPortion, estimateRecipe } from "../../src/features/nutrition/domain.ts";
import { privateJournalExportName } from "./owned-private-journal-export.mjs";
import { createPlanningDatabaseFixture } from "./planning-database-browser.mjs";
import { openPrivateJournalFormsScratch } from "./private-journal-export-fixture.mjs";
import {
  createPrivateJournalFormsSession,
  privateJournalFormsFrames,
} from "./private-journal-forms-session.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const worker = fileURLToPath(new URL("../check-owned-native-journal-forms.ps1", import.meta.url));
const pwsh = join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
);
const pageOrigin = "http://127.0.0.1:5291";

async function runForms(session, launch, temp, runtimeDigest, report) {
  report.formsPhase = "launch";
  const exerciseLauncherExit = launch.step === "parent_exit";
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
  let requestedLauncherExit = false;
  let exitTimeout;
  try {
    await send(launch);
    for await (const frame of privateJournalFormsFrames(child.stdout)) {
      assert.ok(!result, "Unexpected Forms message after report");
      if (frame?.kind === "parent_exit_ready") {
        assert.ok(
          exerciseLauncherExit && !requestedLauncherExit && Object.keys(frame).length === 1,
        );
        requestedLauncherExit = true;
        report.formsPhase = "launcher_exit_requested";
        session.close();
        assert.equal(child.kill(), true, "Unable to stop the disposable launcher");
        exitTimeout = setTimeout(
          () => child.stdout.destroy(new Error("Forms launcher-exit report timed out")),
          9000,
        ).unref();
      } else if (frame?.kind === "result") {
        assert.ok(
          Object.keys(frame).length === 2 && frame.report && typeof frame.report === "object",
        );
        result = frame.report;
        session.close();
        child.stdin.end();
      } else {
        await send(await session.respond(frame));
      }
    }
    code = await completion;
  } finally {
    clearTimeout(exitTimeout);
    session.close();
    child.stdin.destroy();
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await completion;
  }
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
    assert.ok(requestedLauncherExit && exitSignal === "SIGTERM" && code === null);
    assert.equal(result.clearedAndClosedAfterLauncherExit, true);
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
  const open = (authorize) => createPrivateJournalFormsSession({ authorize, post });
  assert.equal(await open(() => verifyViewer(peer.token)), undefined);
  assert.equal(await open(() => verifyViewer(ordinaryToken)), undefined);
  assert.equal(await open(() => verifyWrongInstallation(owner.token)), undefined);
  report.formsPeerUnmarkedAndWrongInstallationDeniedBeforeLaunch = true;
  const recipe = await prepareRecipePortion({ backend, owner, peer, report });
  const scratch = await openPrivateJournalFormsScratch(join(root, "dist"));
  try {
    const runtimeDigest = createHash("sha256")
      .update(await readFile(pwsh))
      .digest("hex");
    async function run(step, portionEstimate = recipe.portionEstimate) {
      const session = await open(() => verifyViewer(owner.token));
      assert.ok(session, "Owner and installation are not active");
      try {
        const launch = session.launch(step, portionEstimate);
        report.formsStep = step;
        console.log(`DEV11 Windows Forms ${step}`);
        return await runForms(session, launch, scratch.directory, runtimeDigest, report);
      } finally {
        session.close();
      }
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
    await run("parent_exit");
    report.formsStoppedAndClearedOnParentExit = true;
    hold();
    const held = await run("held");
    assert.equal(held.withdrawalWhileHeld, true);
    assert.equal(held.erasureReceiptConfirmed, true);
    assert.equal(held.comparisonHiddenWhileHeld, true);
    report.formsHeldWithdrawalAndErasureQueued = true;
    report.formsParentOnlyAuthenticationPassed = true;
    report.formsVerifiedWerOwnProcessWithoutObservedChildRenderer = true;
    report.isolatedFormsPassed = true;
  } finally {
    await scratch.close();
    report.formsScratchCleaned = true;
  }
}
