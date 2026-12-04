import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { privateJournalViewerHeader } from "./owned-dev11-loopback.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const pwsh = join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
);
const wrapper = fileURLToPath(
  new URL("../check-owned-native-journal-webview.ps1", import.meta.url),
);
const fixtureOrigin = /^http:\/\/127\.0\.0\.1:[1-9]\d{4}$/;
const hopByHop = new Set([
  "connection",
  "keep-alive",
  "transfer-encoding",
  "content-encoding",
  "content-length",
  "set-cookie",
]);

async function runViewer({ proxyPort, viewerProof, account, step, report }) {
  const child = spawn(
    pwsh,
    ["-NoProfile", "-NonInteractive", "-File", wrapper, "-ApplicationFixture"],
    {
      cwd: root,
      windowsHide: true,
      timeout: 175_000,
      stdio: ["pipe", "pipe", "ignore"],
    },
  );
  const chunks = [];
  let bytes = 0;
  child.stdout.on("data", (part) => {
    bytes += part.length;
    if (bytes <= 8192) chunks.push(part);
  });
  child.stdin.on("error", () => {});
  const complete = once(child, "close");
  child.stdin.end(
    JSON.stringify({
      protocol: "winesnap-webview-journal-fixture-v1",
      proxyPort,
      viewerProof,
      step,
      email: account.email,
      password: account.password,
    }) + "\n",
  );
  const [code] = await complete;
  assert.ok(bytes > 0 && bytes <= 8192, "Viewer fixture report unavailable");
  const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  report.webviewStep = step;
  report.webviewPhase = /^[a-z_]{1,60}$/.test(result.phase ?? "") ? result.phase : "unknown";
  report.webviewFixtureCleaned = result.fixtureCleaned === true;
  report.webviewNormalGroupExit = result.browserGroupExitKind === "Normal";
  report.webviewHostWerHeapRestricted = result.viewerHostWerHeapRestricted === true;
  report.webviewBrowserWerHeapObserved = ["no_heap", "not_restricted", "not_registered"].includes(
    result.browserWerHeapState,
  );
  report.webviewBrowserWerHeapRestricted = result.browserWerHeapState === "no_heap";
  if (code !== 0 && /^0x[0-9a-f]{8}$/i.test(result.failureCode ?? ""))
    report.webviewFailureCode = result.failureCode;
  assert.equal(code, 0);
  assert.equal(result.checkPassed, true);
  assert.equal(result.synthetic, true);
  assert.equal(result.realUseQualified, false);
  assert.equal(result.inPrivateVerified, true);
  assert.equal(result.runtimeAndProfileVerified, true);
  assert.equal(result.viewerHostWerHeapRestricted, true);
  assert.equal(result.externalDebuggerRequested, false);
  assert.equal(result.browserExitVerified, true);
  assert.equal(result.browserGroupExitKind, "Normal");
  assert.equal(result.retirement, "removed");
  assert.equal(result.fixtureCleaned, true);
  assert.equal(result.failureFolder, "owner_system_acl_observed");
  return result;
}

function viewerProxyStatus(port, target, previousProof) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      host: "127.0.0.1",
      port,
      path: target,
      headers: previousProof ? { [privateJournalViewerHeader]: previousProof } : {},
      signal: AbortSignal.timeout(3000),
    });
    request.once("error", reject);
    request.once("response", (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.end();
  });
}

export async function verifyPrivateJournalWebView({
  base,
  gate,
  fixtureApi,
  owner,
  peer,
  report,
  maintenance,
  exportFixture,
  viewerProof,
  bridgeOrigin,
  routeFixture,
}) {
  assert.deepEqual(
    [base, gate, fixtureApi],
    ["http://127.0.0.1:5291", "http://127.0.0.1:5292", "http://127.0.0.1:54323"],
  );
  assert.match(bridgeOrigin, fixtureOrigin);
  assert.match(viewerProof, /^[a-f0-9]{64}$/);
  assert.ok(maintenance?.supersedeNotice);
  const allowedOrigins = new Set([base, gate, fixtureApi]);
  const withoutProof = await fetch(bridgeOrigin + "/api/dev11/journal", {
    method: "POST",
    headers: {
      Origin: base,
      Authorization: `Bearer ${owner.token}`,
      "Content-Type": "application/json",
    },
    body: '{"action":"read"}',
  });
  assert.equal(withoutProof.status, 404);
  report.directJournalWithoutViewerDenied = true;
  let running;
  let exportFile;
  let proxyFailures = 0;
  let peerDenials = 0;
  let readingWrites = 0;
  let erased = false;
  let readingsWithdrawn = false;
  let obsoleteGoalWithdrawn = false;
  const proxy = createServer({ headersTimeout: 5000, requestTimeout: 15000 }, (req, res) => {
    const active = running;
    const deny = () => res.writeHead(403, { "Cache-Control": "no-store" }).end();
    if (
      !active ||
      req.socket.remoteAddress !== "127.0.0.1" ||
      !req.url?.startsWith("http://127.0.0.1:")
    )
      return deny();
    void (async () => {
      const target = new URL(req.url);
      if (!allowedOrigins.has(target.origin) || target.username || target.password || target.hash)
        return deny();
      const preflight =
        req.method === "OPTIONS" && target.origin !== base && req.headers.origin === base;
      if (!preflight && req.headers[privateJournalViewerHeader] !== active.proof) return deny();
      if (req.headers.origin && req.headers.origin !== base) return deny();
      if (!["GET", "HEAD", "POST", "OPTIONS"].includes(req.method)) return deny();
      if (
        target.origin === fixtureApi &&
        target.pathname === "/auth/v1/token" &&
        !preflight &&
        req.method !== "POST"
      )
        return deny();

      const parts = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 8192 || running !== active) return deny();
        parts.push(part);
      }
      const buffer = size ? Buffer.concat(parts, size) : null;
      const json = () => JSON.parse(buffer.toString("utf8"));
      if (target.origin === fixtureApi && req.headers.authorization?.startsWith("Bearer eyJ"))
        assert.equal(req.headers.authorization, `Bearer ${active.account.token}`);
      if (target.origin === fixtureApi && target.pathname === "/auth/v1/token" && !preflight) {
        const credentials = json();
        assert.ok(
          credentials.email === active.account.email &&
            credentials.password === active.account.password,
        );
      }
      const request = {
        url: () => target.href,
        method: () => req.method,
        headers: () => req.headers,
        allHeaders: () => req.headers,
        postData: () => buffer?.toString("utf8"),
        postDataBuffer: () => buffer,
        postDataJSON: json,
      };
      await routeFixture(
        {
          request: () => request,
          abort: async () => {
            if (!res.headersSent) deny();
          },
          async fulfill({ status, headers = {}, body }) {
            if (running !== active) return deny();
            if (target.origin === gate && req.method === "POST") {
              if (
                active.step === "peer" &&
                status === 401 &&
                target.pathname === "/api/dev11/journal"
              )
                peerDenials++;
              if (
                active.step === "record" &&
                target.pathname === "/api/dev11/journal" &&
                json().action === "addReading"
              ) {
                assert.equal(status, 200);
                readingWrites++;
              }
              if (status === 200 && target.pathname === "/api/dev11/export") {
                assert.equal(active.step, "record");
                assert.equal(exportFile, undefined);
                assert.match(headers["cache-control"], /no-store/);
                assert.equal(headers["content-disposition"], undefined);
                const receipt = JSON.parse(body.toString("utf8"));
                assert.deepEqual(Object.keys(receipt), ["file"]);
                exportFile = receipt.file;
              }
              if (
                status === 200 &&
                active.step === "withdraw" &&
                target.pathname === "/api/dev11/journal"
              ) {
                const command = json();
                if (command.action === "disable") {
                  const reply = JSON.parse(body.toString("utf8"));
                  if (command.feature === "readings") {
                    assert.ok(
                      reply.maintenancePaused &&
                        !reply.state.readingsChoice.enabled &&
                        !reply.state.readings.length,
                    );
                    readingsWithdrawn = true;
                    await maintenance.supersedeNotice();
                  } else {
                    assert.ok(!reply.state.goalChoice.enabled && reply.state.goal === null);
                    obsoleteGoalWithdrawn = true;
                  }
                }
              }
              if (target.pathname === "/api/dev11/account-erasure" && status === 202) {
                assert.equal(active.step, "withdraw");
                assert.deepEqual(JSON.parse(body.toString("utf8")), {
                  complete: false,
                  queued: true,
                });
                erased = true;
              }
            }
            const safe = Object.fromEntries(
              Object.entries(headers).filter(([name]) => !hopByHop.has(name.toLowerCase())),
            );
            res.writeHead(status, { ...safe, "cache-control": "private, no-store" });
            res.end(body);
          },
        },
        active.account,
      );
    })().catch(() => {
      proxyFailures++;
      if (!res.headersSent) return deny();
      res.destroy();
    });
  });
  proxy.on("connect", (_, socket) => socket.destroy());
  proxy.on("upgrade", (_, socket) => socket.destroy());
  proxy.setTimeout(60_000, (socket) => socket.destroy());
  try {
    proxy.listen({ host: "127.0.0.1", port: 0, exclusive: true });
    await once(proxy, "listening");
    const proxyPort = proxy.address().port;
    let previousProof;
    async function run(step, account) {
      const currentProof = randomBytes(32).toString("hex");
      running = { step, account, proof: currentProof };
      try {
        assert.equal(await viewerProxyStatus(proxyPort, base + "/login", previousProof), 403);
        report.phase = `webview_${step}`;
        console.log(`DEV11 WebView2 ${step}`);
        return await runViewer({ proxyPort, viewerProof: currentProof, account, step, report });
      } finally {
        previousProof = currentProof;
        running = undefined;
      }
    }
    const record = await run("record", owner);
    assert.ok(record.independentChoices && record.methodsSeparated && record.protectedExport);
    assert.ok(record.compactAndWideLayoutVerified && record.invalidReadingDenied);
    assert.ok(record.noPrivateValuesInWebStorage && record.pageHideClearedAndReturnRevalidated);
    assert.equal(readingWrites, 3);
    assert.ok(exportFile);
    const data = await exportFixture.read(exportFile);
    assert.equal(data.version, 1);
    assert.deepEqual(data.goal, { grams: "41.53", period: "meal" });
    assert.deepEqual(
      data.readings.map(({ reading }) => [reading.method, reading.unit, reading.value]).sort(),
      [
        ["blood", "mmol/L", "7.381"],
        ["breath", "ppm", "421.013"],
        ["urine", "category", "trace"],
      ],
    );
    assert.ok(data.readings.every(({ reading }) => Number.isFinite(Date.parse(reading.at))));
    report.webviewProtectedExportPassed = true;
    report.webviewMethodsSeparated = true;
    report.webviewCompactAndWideLayoutVerified = true;
    report.webviewInvalidReadingDidNotWrite = true;
    report.webviewLifecyclePrivacyPassed = true;
    const denied = await run("peer", peer);
    assert.ok(denied.peerDenied && peerDenials > 0);
    report.webviewPeerDenied = true;
    await maintenance.hold();
    const withdrawn = await run("withdraw", owner);
    assert.ok(
      withdrawn.withdrawalWhileHeld && readingsWithdrawn && obsoleteGoalWithdrawn && erased,
    );
    assert.equal(
      proxyFailures +
        (report.browserFixtureFailures ?? 0) +
        (report.externalRequests ?? 0) +
        (report.mutations ?? 0),
      0,
    );
    assert.equal(report.realFixtureLogins, 3);
    report.unboundAndPreviousViewerProofsDenied = true;
    report.protectedLocalExportPassed = true;
    report.browserWithdrawalResponseConfirmed = true;
    report.supersededChoiceWithdrawalPassed = true;
    report.profileRequestedNativeErasure = true;
    report.isolatedBrowserPassed = true;
  } finally {
    if (proxy.listening) {
      const closed = once(proxy, "close");
      proxy.close();
      proxy.closeAllConnections();
      await closed;
    }
    report.webviewProxyFailures = proxyFailures;
    report.webviewErasureResponseSeen = erased;
  }
}
