import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openDev11Loopback, privateJournalViewerHeader } from "./owned-dev11-loopback.mjs";
import { privateJournalExportName } from "./owned-private-journal-export.mjs";
import { openPrivateJournalFormsScratch } from "./private-journal-export-fixture.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const worker = fileURLToPath(new URL("../check-owned-native-journal-forms.ps1", import.meta.url));
const pwsh = join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
);
const pageOrigin = "http://127.0.0.1:5291";

async function runForms(input, temp, runtimeDigest, report) {
  const child = spawn(pwsh, ["-NoProfile", "-NonInteractive", "-STA", "-File", worker], {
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
  const chunks = [];
  let bytes = 0;
  child.stdout.on("data", (part) => {
    bytes += part.length;
    if (bytes <= 8192) chunks.push(part);
  });
  child.stdin.on("error", () => {});
  const completion = once(child, "close");
  child.stdin.end(
    JSON.stringify({ protocol: "winesnap-native-forms-fixture-v1", ...input }) + "\n",
  );
  const [code] = await completion;
  assert.ok(bytes > 0 && bytes <= 8192, "Viewer fixture report unavailable");
  const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  report.formsPhase = /^[a-z_]{1,60}$/.test(result.phase ?? "") ? result.phase : "unknown";
  if (code !== 0 && /^0x[0-9a-f]{8}$/i.test(result.failureCode ?? "")) {
    report.formsFailureCode = result.failureCode;
    if (
      /^(?:check-)?owned-native-journal-forms(?:-journey)?\.ps1:\d{1,4}$/.test(
        result.failureSite ?? "",
      )
    )
      report.formsFailureSite = result.failureSite;
  }
  assert.equal(code, 0);
  for (const key of [
    "synthetic",
    "completed",
    "detachedConsoleWithPipes",
    "nativeFormsControls",
    "werHostRestricted",
    "noChildRendererObserved",
  ])
    assert.equal(result[key], true);
  assert.equal(result.realUseQualified, false);
  if (result.detachedSystemConsoleHelperObserved === true)
    report.formsDetachedSystemConsoleHelperObserved = true;
  return result;
}

export async function verifyPrivateJournalForms({
  fixtureRun,
  ownerToken,
  peerToken,
  proof,
  runtime,
  eraseAccount,
  exports,
  priorExport,
  hold,
  report,
}) {
  assert.equal(process.platform, "win32");
  assert.match(fixtureRun, /^[a-f0-9]{16}$/);
  const scratch = await openPrivateJournalFormsScratch(join(root, "dist"));
  try {
    const runtimeDigest = createHash("sha256")
      .update(await readFile(pwsh))
      .digest("hex");
    let previousProof;
    async function run(step, token) {
      const currentProof = randomBytes(32).toString("hex");
      const bridge = await openDev11Loopback({
        proof,
        localHandler: runtime,
        eraseAccount,
        pageOrigin,
        port: 0,
        writeExport: exports.write,
        viewerProof: currentProof,
      });
      try {
        const { port } = bridge.address();
        for (const stale of [undefined, previousProof].filter((value, i) => value || i === 0)) {
          const denied = await fetch(`http://127.0.0.1:${port}/api/dev11/journal`, {
            method: "POST",
            headers: {
              Origin: pageOrigin,
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              ...(stale ? { [privateJournalViewerHeader]: stale } : {}),
            },
            body: '{"action":"read"}',
            redirect: "error",
            signal: AbortSignal.timeout(6000),
          });
          assert.equal(denied.status, 404);
          await denied.body?.cancel();
        }
        report.formsStep = step;
        console.log(`DEV11 Windows Forms ${step}`);
        return await runForms(
          { port, proof: currentProof, step, run: fixtureRun, token },
          scratch.directory,
          runtimeDigest,
          report,
        );
      } finally {
        const closed = once(bridge, "close");
        bridge.close();
        bridge.closeAllConnections();
        await closed;
        previousProof = currentProof;
      }
    }

    const owner = await run("owner", ownerToken);
    for (const key of [
      "independentChoices",
      "invalidReadingDenied",
      "methodsSeparated",
      "editAndDeletePassed",
      "compactAndWideControlsFit",
      "expiryClearedView",
      "exportReceiptOnly",
    ])
      assert.equal(owner[key], true);
    assert.match(owner.exportReceipt, privateJournalExportName);
    const exported = await exports.read(owner.exportReceipt, { priorFile: priorExport });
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
    assert.equal((await run("peer", peerToken)).peerDenied, true);
    report.formsPeerDenied = true;
    hold();
    const held = await run("held", ownerToken);
    assert.equal(held.withdrawalWhileHeld, true);
    assert.equal(held.erasureReceiptConfirmed, true);
    report.formsHeldWithdrawalAndErasureQueued = true;
    report.formsViewerProofRotated = true;
    report.formsVerifiedWerOwnProcessWithoutObservedChildRenderer = true;
    report.isolatedFormsPassed = true;
  } finally {
    await scratch.close();
    report.formsScratchCleaned = true;
  }
}
