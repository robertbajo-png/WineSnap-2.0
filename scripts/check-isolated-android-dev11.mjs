import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { openAndroidMirror } from "./lib/android-emulator-mirror.mjs";
import { isolatedPlanningBackend } from "./lib/isolated-planning-backend.mjs";
import { nativeDormantWebRevision } from "./lib/owned-native-journal-dormant.mjs";
import {
  journalDeliveryLabel,
  journalExportPriorWebImage,
} from "./lib/owned-private-journal-delivery.mjs";
import { createPlanningDatabaseFixture } from "./lib/planning-database-browser.mjs";
import { candidateWebRevision } from "./lib/private-journal-dormant-candidate.mjs";

assert.equal(process.platform, "win32");
const demo = process.argv[2] === "--demo";
const releaseCandidate = process.argv[2] === "--release-candidate";
assert.equal(process.argv.length, demo || releaseCandidate ? 3 : 2);
const webRevision = releaseCandidate ? nativeDormantWebRevision : candidateWebRevision;
const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(root));
const serial = "emulator-5580";
const avd = "ScentSnap_API35";
const pkg = demo ? "se.boleoai.winesnap.emulatordemo" : "se.boleoai.winesnap.dev11probe";
const preview = "se.boleoai.winesnap.emulator";
const activity = preview + ".PreviewActivity";
const base = "http://127.0.0.1:5329";
const fixtureOrigin = "http://127.0.0.1:54323";
const demoPort = 5333;
const demoMs = 30 * 60 * 1000;
const key = "sb_publishable_runtime_check_not_a_real_key";
const journalPaths = ["/api/dev11/journal", "/api/dev11/export", "/api/dev11/account-erasure"];
const sdk = join(process.env.LOCALAPPDATA, "Android/Sdk");
const powershell = join(
  homedir(),
  ".cache/codex-runtimes/codex-primary-runtime/dependencies/native/powershell/pwsh.exe",
);
const exec = promisify(execFile);
const report = {
  checkedAt: new Date().toISOString(),
  demo,
  webRevision,
  synthetic: true,
  physicalDevice: false,
  androidFileDownloadVerified: false,
  installedAppTouched: false,
  productionTouched: false,
  hostedTestTouched: false,
  phase: "verify_emulator_scope",
  realFixtureLogins: 0,
  isolatedHttpRequests: 0,
  mutations: 0,
  externalRequests: 0,
  fixtureErrors: 0,
  pageErrors: 0,
  completed: false,
  cleanupCompleted: false,
};
const backend = isolatedPlanningBackend(report, {
  meals: true,
  mealPhotos: true,
  privateJournal: true,
});
const run = async (file, args, timeout = 10000) =>
  (
    await exec(file, args, {
      cwd: root,
      timeout,
      maxBuffer: 128 * 1024,
      windowsHide: true,
    })
  ).stdout.trim();
const adbPath = join(sdk, "platform-tools/adb.exe");
const adb = (...args) => run(adbPath, ["-s", serial, ...args]);
const stage = (phase) => {
  report.phase = phase;
  console.log("DEV11 Android " + phase);
};
const present = async (name) =>
  (await adb("shell", "pm", "list", "packages", name)).split(/\r?\n/).includes("package:" + name);
async function checkDevice() {
  const devices = (await run(adbPath, ["devices"])).split(/\r?\n/).slice(1).filter(Boolean);
  assert.deepEqual(
    devices.map((row) => row.split(/\s+/)),
    [[serial, "device"]],
  );
  assert.equal((await adb("emu", "avd", "name")).split(/\r?\n/)[0].trim(), avd);
}
async function checkIsolatedDevice() {
  await checkDevice();
  assert.equal(await adb("reverse", "--list"), "");
  assert.equal(await adb("forward", "--list"), "");
}
async function installedDigest(name) {
  const path = /^package:(\/data\/app\/[a-z0-9+_/~=.%-]+\/base\.apk)$/i.exec(
    await adb("shell", "pm", "path", name),
  );
  assert.ok(path);
  const digest = (await adb("shell", "sha256sum", path[1])).split(/\s+/)[0];
  assert.match(digest, /^[a-f0-9]{64}$/);
  return digest;
}
function limited(promise, seconds = 20) {
  let timeout;
  const expiry = new Promise((_, reject) => {
    timeout = setTimeout(() => reject(new Error("Android probe timed out")), seconds * 1000);
  });
  return Promise.race([promise, expiry]).finally(() => clearTimeout(timeout));
}

async function keepDemoOpen(page) {
  let end;
  const done = new Promise((resolve) => {
    end = resolve;
  });
  const expiry = setTimeout(end, demoMs);
  page.once("close", end);
  process.once("SIGINT", end);
  process.once("SIGTERM", end);
  try {
    await done;
  } finally {
    clearTimeout(expiry);
    page.off("close", end);
    process.off("SIGINT", end);
    process.off("SIGTERM", end);
  }
}

let apk,
  probeDigest,
  previewDigest,
  installed = false,
  device,
  closeMirror,
  restorePreview = false;
try {
  await checkIsolatedDevice();
  assert.equal(await adb("shell", "getprop", "ro.build.version.sdk"), "35");
  const readOnly = await run(powershell, [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    `
    $vm = @(Get-CimInstance Win32_Process -Filter "Name LIKE 'qemu-system%'");
    if ($vm.Count -eq 1 -and $vm[0].CommandLine -match '\\bScentSnap_API35\\b' -and
        $vm[0].CommandLine -match '\\s-read-only(?:\\s|$)') { 'yes' }
  `,
  ]);
  assert.equal(readOnly, "yes");
  assert.equal(await present(pkg), false);
  assert.equal(await present(preview), true);
  previewDigest = await installedDigest(preview);
  const resumed = (await adb("shell", "dumpsys", "activity", "activities"))
    .split(/\r?\n/)
    .filter((line) => /(?:mResumedActivity|topResumedActivity)=/.test(line));
  restorePreview = resumed.some((line) => line.includes(preview + "/.PreviewActivity"));
  assert.ok(restorePreview || resumed.every((line) => /com\.android\.launcher3\//.test(line)));

  stage("build_and_verify_temporary_apk");
  const build = JSON.parse(
    await run(
      powershell,
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        join(root, "scripts/build-android-emulator-preview.ps1"),
        demo ? "-Demo" : "-JournalProbe",
      ],
      60000,
    ),
  );
  assert.equal(build.Package, pkg);
  assert.equal(build.IsolatedPreview, true);
  apk = await realpath(build.Apk);
  assert.match(
    relative(root, apk).replaceAll("\\", "/"),
    demo
      ? /^dist\/android-demo-[a-f0-9]{32}\/WineSnap-Demo\.apk$/
      : /^dist\/android-dev11-probe-[a-f0-9]{32}\/WineSnap-DEV11-Probe\.apk$/,
  );
  probeDigest = createHash("sha256")
    .update(await readFile(apk))
    .digest("hex");
  await checkIsolatedDevice();
  assert.equal(await present(pkg), false);
  assert.match(await adb("install", apk), /\bSuccess$/);
  installed = true;
  assert.equal(await installedDigest(pkg), probeDigest);
  assert.doesNotMatch(
    await adb("shell", "dumpsys", "package", pkg),
    /android\.permission\.INTERNET/,
  );
  stage("start_temporary_webview");
  assert.match(
    await run(
      adbPath,
      ["-s", serial, "shell", "am", "start", "-W", "-n", pkg + "/" + activity],
      45000,
    ),
    /Status: ok/,
  );

  stage("connect_only_to_probe_webview");
  const { _android } = await import(
    pathToFileURL(
      join(
        homedir(),
        ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs",
      ),
    ).href
  );
  const devices = await limited(
    _android.devices({ host: "127.0.0.1", port: 5037, omitDriverInstall: true }),
  );
  assert.deepEqual(
    devices.map((entry) => entry.serial()),
    [serial],
  );
  [device] = devices;
  const view = await device.webView({ pkg }, { timeout: 15000 });
  const page = await limited(view.page());
  page.setDefaultTimeout(15000);
  report.androidWebViewVersion = (await page.evaluate(() => navigator.userAgent)).match(
    /Chrome\/[0-9.]+/,
  )?.[0];
  assert.ok(report.androidWebViewVersion);
  const canary = base + "/fixture-canary";
  await page.route(canary, (route) => route.fulfill({ body: "Only from the ADB test relay" }));
  assert.equal(
    await (await page.goto(canary, { timeout: 12000 })).text(),
    "Only from the ADB test relay",
  );
  await page.unroute(canary);
  report.noAndroidInternetPermission = true;
  report.routedOverAdbWithoutPortForwarding = true;

  stage("boot_disposable_backend_and_compiled_web");
  await backend.boot();
  assert.equal(report.isolatedMigrationsApplied, 42);
  const container = backend.journalDeliveryFixture(journalExportPriorWebImage, true, webRevision);
  const { candidate } = await container.images();
  report.syntheticWebImage = candidate;
  await container.startWeb(candidate, journalDeliveryLabel);
  await container.verifyGuardedRuntime(candidate);
  const fixture = await createPlanningDatabaseFixture({
    backend,
    base,
    origin: fixtureOrigin,
    key,
    report,
    pantry: true,
    mealPhotos: true,
    relayWeb: backend.requestWeb,
  });
  const wines = demo
    ? ["Rött exempelvin", "Annat testkontos vin"]
    : ["Syntetiskt mobilvin A", "Syntetiskt mobilvin B"];
  const accounts = [fixture.owner, fixture.peer];
  for (const [index, account] of accounts.entries()) {
    const saved = await backend.admin("/wines", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ user_id: account.id, wine_name: wines[index], is_public: false }),
    });
    assert.equal(saved.status, 201);
  }
  page.on("pageerror", () => {
    report.pageErrors++;
  });
  await page.addInitScript(() => localStorage.setItem("lang", "sv"));
  await page.route("**/*", async (route) => {
    try {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === base && url.pathname === "/sw.js") return await route.abort();
      if (url.origin !== base || !url.pathname.startsWith("/api/"))
        return await fixture.route(route);
      assert.equal(url.search, "");
      assert.equal(request.method(), "POST");
      if (journalPaths.includes(url.pathname))
        return await route.fulfill(await backend.requestWeb(url.pathname, "POST"));
      assert.equal(url.pathname, "/api/privacy/privacy-export");
      const ownerId = fixture.browserOwner(request.headers().authorization?.slice(7));
      const owner = accounts.find(({ id }) => id === ownerId);
      assert.ok(owner);
      const response = await fixture.exportAccount(owner, (name) =>
        ["KITCHEN_CORE_ENABLED", "MEALS_ENABLED"].includes(name) ? "true" : undefined,
      );
      assert.equal(response.status, 200);
      return await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      });
    } catch {
      report.fixtureErrors++;
      await route.abort().catch(() => undefined);
    }
  });

  const go = (path) => page.goto(base + path, { waitUntil: "networkidle" });
  const signOut = page.getByRole("button", { name: "Logga ut", exact: true });
  const privacy = page.getByRole("heading", { name: "Dina data", exact: true });
  const validateWidth = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    );
  const signIn = async (account) => {
    await go("/login");
    await page.locator("#email").fill(account.email);
    await page.locator("#password").fill(account.password);
    await page.getByRole("button", { name: "Logga in", exact: true }).click();
    await page.waitForURL(base + "/");
  };
  if (demo) {
    stage("verify_interactive_demo");
    const profile = await backend.admin("/profiles?id=eq." + fixture.owner.id + "&select=id", {
      method: "PATCH",
      headers: { "content-type": "application/json", prefer: "return=representation" },
      body: JSON.stringify({ onboarded_at: new Date().toISOString() }),
    });
    assert.equal(profile.status, 200);
    assert.deepEqual(await profile.json(), [{ id: fixture.owner.id }]);
    const recipeName = "Rostad tomatpasta (demo)";
    await signIn(fixture.owner);
    await fixture.recipe(fixture.owner, recipeName);
    await go("/kitchen#recipes");
    await page.getByText(recipeName, { exact: true }).first().waitFor();
    assert.equal(await validateWidth(), true);
    assert.equal(await page.locator('option[value="private-journal"]').count(), 0);
    await go("/cellar");
    await page.getByText(wines[0], { exact: true }).waitFor();
    assert.equal(await page.getByText(wines[1], { exact: true }).count(), 0);
    assert.equal(await validateWidth(), true);
    await go("/");
    await page.locator('a[href="/kitchen"]').first().waitFor({ state: "attached" });
    assert.equal(page.url(), base + "/");
    assert.equal(await validateWidth(), true);
    assert.equal(report.realFixtureLogins, 1);
    for (const field of ["externalRequests", "fixtureErrors", "pageErrors"])
      assert.equal(report[field], 0);
    await checkIsolatedDevice();
    const capture = async () => {
      if (new URL(page.url()).origin !== base) throw new Error("Demo WebView left its test origin");
      return page.screenshot({ scale: "css", timeout: 5000 });
    };
    const frame = await capture();
    await writeFile(join(dirname(apk), "demo.png"), frame, { flag: "wx" });
    closeMirror = await openAndroidMirror(demoPort, capture);
    report.demoVerifiedViews = ["home", "kitchen", "cellar"];
    report.viewer = `http://127.0.0.1:${demoPort}/`;
    report.demoExpiresAt = new Date(Date.now() + demoMs).toISOString();
    await writeFile(join(dirname(apk), "demo-ready.json"), JSON.stringify(report, null, 2) + "\n", {
      flag: "wx",
    });
    stage("interactive_demo_ready");
    await keepDemoOpen(page);
  }
  for (const [index, account] of (demo ? [] : accounts).entries()) {
    stage(index === 0 ? "owner_login_and_mobile_boundary" : "peer_login_and_mobile_boundary");
    await signIn(account);
    await go("/kitchen#private-journal");
    await page.getByRole("option", { name: "Receptens näring" }).waitFor({ state: "attached" });
    assert.equal(await page.locator('option[value="private-journal"]').count(), 0);
    assert.equal(await page.getByRole("region", { name: "Mål och mätningar" }).count(), 0);
    assert.equal(await validateWidth(), true);
    const width = await page.evaluate(() => document.documentElement.clientWidth);
    assert.ok(width >= 320 && width <= 480);
    report.cssViewportWidth = width;
    const refusals = await page.evaluate(async (paths) => {
      const result = [];
      for (const path of paths) {
        const response = await fetch(path, { method: "POST", body: "{}" });
        result.push({
          status: response.status,
          cache: response.headers.get("cache-control") ?? "",
        });
      }
      return result;
    }, journalPaths);
    assert.ok(refusals.every(({ status }) => status === 404));
    assert.ok(refusals.slice(0, 2).every(({ cache }) => /no-store/.test(cache)));

    await go("/me");
    await privacy.waitFor();
    await signOut.waitFor();
    assert.equal(await page.locator('a[href$="#private-journal"]').count(), 0);
    assert.equal(await validateWidth(), true);
    await page.evaluate(() => {
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.download.startsWith("winesnap-export-") && this.href.startsWith("blob:")) {
          void fetch(this.href)
            .then((response) => response.json())
            .then((payload) => {
              window.dev11FixtureExport = payload;
            });
          return;
        }
        click.call(this);
      };
    });
    await page.getByRole("button", { name: "Exportera mina uppgifter", exact: true }).click();
    const result = await (await page.waitForFunction(() => window.dev11FixtureExport)).jsonValue();
    assert.ok(result?.account?.id === account.id);
    assert.deepEqual(
      result.tables.wines.map(({ wine_name }) => wine_name),
      [wines[index]],
    );
    assert.doesNotMatch(
      JSON.stringify(result),
      /"(?:winesnap_dev11_\w*|winesnap_native_erasure\w*|readings?|goalChoice|readingsChoice)"\s*:/i,
    );
    await signOut.click();
    await signOut.waitFor({ state: "hidden" });
  }
  if (!demo) {
    assert.equal(report.realFixtureLogins, 2);
    for (const field of ["externalRequests", "mutations", "fixtureErrors", "pageErrors"])
      assert.equal(report[field], 0);
    await checkIsolatedDevice();
    report.directJournalAndErasureDenied = true;
    report.ordinaryOwnerExportsIsolated = true;
    report.mobileLayoutFits = true;
  }
  report.completed = true;
} catch (error) {
  report.failure = error.name;
  report.failureLine = /check-isolated-android-dev11\.mjs:(\d+):/.exec(error.stack)?.[1];
} finally {
  let cleanup = true;
  if (closeMirror)
    await closeMirror().catch(() => {
      cleanup = false;
    });
  if (device)
    await limited(device.close(), 5).catch(() => {
      cleanup = false;
    });
  if (installed) {
    try {
      await checkDevice();
      assert.equal(await installedDigest(pkg), probeDigest);
      assert.equal(await adb("uninstall", pkg), "Success");
      assert.equal(await present(pkg), false);
      assert.equal(await installedDigest(preview), previewDigest);
      report.existingPreviewUnchanged = true;
      if (restorePreview)
        assert.match(
          await adb("shell", "am", "start", "-W", "-n", preview + "/.PreviewActivity"),
          /Status: ok/,
        );
      report.temporaryApkRemoved = true;
    } catch {
      cleanup = false;
    }
  }
  report.cleanupCompleted = (await backend.close().catch(() => false)) && cleanup;
}
if (apk)
  await writeFile(join(dirname(apk), "report.json"), JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
  });
console.log(JSON.stringify(report, null, 2));
if (!report.completed || !report.cleanupCompleted) process.exitCode = 1;
