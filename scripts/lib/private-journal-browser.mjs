import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openDev11Loopback, privateJournalViewerHeader } from "./owned-dev11-loopback.mjs";
import { createPlanningDatabaseFixture } from "./planning-database-browser.mjs";
import { openPrivateJournalExportFixture } from "./private-journal-export-fixture.mjs";
import { verifyPrivateJournalWebView } from "./private-journal-webview.mjs";

const base = "http://127.0.0.1:5291";
const gate = "http://127.0.0.1:5292";
const fixtureApi = "http://127.0.0.1:54323";
const ordinaryExportUrl = fixtureApi + "/functions/v1/privacy-export";
const ordinaryWine = "Syntetiskt exportvin";
const otherAccountWine = "Syntetiskt vin i annat konto";
const enabledExportScopes = new Set([
  "KITCHEN_CORE_ENABLED",
  "AI_CHEF_ENABLED",
  "MEALS_ENABLED",
  "OWNED_MEAL_PHOTO_EXPORT",
]);
const key = "sb_publishable_runtime_check_not_a_real_key";
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function address(server) {
  return "http://127.0.0.1:" + server.address().port;
}
async function listen(server, port = 0) {
  server.listen({ host: "127.0.0.1", port, exclusive: true });
  await once(server, "listening");
  return server;
}
async function stop(server) {
  if (!server) return;
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections();
  await closed;
}
async function asRouteResponse(response) {
  const headers = Object.fromEntries(response.headers);
  for (const key of [
    "content-encoding",
    "content-length",
    "transfer-encoding",
    "connection",
    "keep-alive",
  ])
    delete headers[key];
  return { status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) };
}

const journalPost = (request, path, action) =>
  request.method() === "POST" &&
  request.url() === gate + "/api/dev11/" + path &&
  request.postDataJSON()?.action === action;

async function checkOrdinaryDownload(download, owner, recipe, privateFile) {
  try {
    assert.match(download.suggestedFilename(), /^winesnap-export-\d{4}-\d{2}-\d{2}\.json$/);
    const stream = await download.createReadStream();
    const chunks = [];
    let bytes = 0;
    for await (const chunk of stream) {
      bytes += chunk.length;
      assert.ok(bytes <= 128 * 1024, "Unexpected ordinary fixture export size");
      chunks.push(chunk);
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    assert.equal(payload.format, "WineSnap user export v2");
    assert.equal(payload.account.id, owner.id);
    assert.deepEqual(
      payload.tables.wines.map(({ wine_name }) => wine_name),
      [ordinaryWine],
    );
    assert.deepEqual(
      payload.tables.kitchen_recipe_versions.map(({ id }) => id),
      [recipe.id],
    );
    for (const table of ["food_memory_state", "kitchen_households", "kitchen_photo_meals"])
      assert.ok(Array.isArray(payload.tables[table]));
    const privateValues = new Set([7.381, "7.381", "7,381", 41.53, "41.53", "41,53", privateFile]);
    const queue = [payload];
    while (queue.length) {
      const current = queue.pop();
      assert.ok(!privateValues.has(current), "Private fixture value in the ordinary export");
      if (!current || typeof current !== "object") continue;
      for (const [name, value] of Object.entries(current)) {
        assert.doesNotMatch(
          name,
          /^(?:winesnap_dev11_.*|winesnap_native_erasure.*|readings?|goal|readingsChoice|goalChoice)$/i,
        );
        queue.push(value);
      }
    }
  } finally {
    await download.delete();
  }
}

export async function verifyPrivateJournalBrowser({
  backend,
  owner,
  peer,
  handler,
  proof,
  report,
  maintenance,
  eraseAccount,
  erasureOperation,
  webview = false,
}) {
  const root = new URL("../../", import.meta.url);
  const entry = fileURLToPath(new URL("dist/private-journal-runtime/server/index.mjs", root));
  const directory = fileURLToPath(new URL("dist/private-journal-check/", root));
  const viewerProof = webview ? randomBytes(32).toString("hex") : undefined;
  const checkOrdinaryExport = Boolean(eraseAccount && !webview);
  let proxy, upstream, bridge, web, browser, exportFixture;
  let cleanup = true;
  let privateTransportFault;
  let interruptedPrivatePosts = 0;
  const stage = (phase) => {
    report.phase = phase;
    console.log("DEV11 " + phase);
  };
  try {
    await stop(await listen(createServer(), 5291));
    const environment = Object.fromEntries(
      ["Path", "PATH", "SystemRoot", "WINDIR", "TEMP", "TMP"].flatMap((name) =>
        process.env[name] ? [[name, process.env[name]]] : [],
      ),
    );
    web = spawn(process.execPath, [entry], {
      cwd: fileURLToPath(root),
      windowsHide: true,
      stdio: "ignore",
      env: { ...environment, NITRO_HOST: "127.0.0.1", NITRO_PORT: "5291" },
    });
    const ready = await new Promise((resolve) => {
      web.once("error", () => resolve(false));
      void (async () => {
        for (let attempt = 0; attempt < 45 && web.exitCode === null; attempt++) {
          const result = await fetch(base + "/api/health", {
            signal: AbortSignal.timeout(800),
          }).catch(() => null);
          if (result?.ok && (await result.json()).status === "ok") return resolve(true);
          await delay(400);
        }
        resolve(false);
      })();
    });
    assert.equal(ready, true);
    const closed = await fetch(base + "/api/dev11/journal", {
      method: "POST",
      headers: { "content-type": "application/json", "x-winesnap-dev11-proof": proof },
      body: '{"action":"read"}',
    });
    assert.equal(closed.status, 404);
    upstream = await listen(
      createServer((req, res) => {
        void (async () => {
          const exportRequest = req.url === "/api/dev11/export";
          const started = performance.now();
          try {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const response = await handler(
              new Request(address(upstream) + req.url, {
                method: req.method,
                headers: req.headers,
                body: Buffer.concat(chunks),
              }),
            );
            if (exportRequest) report.browserExportUpstreamStatus = response.status;
            res.writeHead(response.status, Object.fromEntries(response.headers));
            res.end(Buffer.from(await response.arrayBuffer()));
          } catch {
            if (!res.headersSent) res.writeHead(500);
            res.end();
          } finally {
            if (exportRequest) {
              report.browserExportUpstreamCalls = (report.browserExportUpstreamCalls ?? 0) + 1;
              report.browserExportUpstreamLastMs = Math.round(performance.now() - started);
            }
          }
        })();
      }),
    );
    report.phase = "browser_private_export_directory";
    await mkdir(directory, { recursive: true });
    exportFixture = await openPrivateJournalExportFixture(directory);
    bridge = await openDev11Loopback({
      proof,
      viewerProof,
      upstream: address(upstream),
      eraseAccount,
      pageOrigin: base,
      port: webview ? 0 : 5292,
      async writeExport(bytes, { signal, confirm }) {
        const started = performance.now();
        report.browserExportWriterReached = true;
        try {
          return await exportFixture.write(bytes, {
            signal,
            confirm() {
              report.browserExportReauthorizationReached = true;
              return confirm();
            },
          });
        } catch (error) {
          report.browserExportWriterAborted = signal.aborted;
          report.browserExportVerifierInterrupted = error?.killed === true;
          throw error;
        } finally {
          report.browserExportWriterMs = Math.round(performance.now() - started);
        }
      },
    });
    assert.equal(
      (
        await fetch(address(bridge) + "/api/dev11/journal", {
          method: "POST",
          headers: {
            Origin: "https://example.invalid",
            ...(viewerProof ? { [privateJournalViewerHeader]: viewerProof } : {}),
          },
        })
      ).status,
      404,
    );

    const fixture = await createPlanningDatabaseFixture({
      backend,
      base,
      origin: fixtureApi,
      key,
      report,
      preparedAccounts: [owner, peer],
      pantry: true,
      relayWeb: async (path, method) =>
        asRouteResponse(await fetch(base + path, { method, redirect: "manual" })),
    });
    await fixture.refreshFixtureLogin(owner);
    const recipe = await fixture.recipe(owner, "Syntetiskt provrecept", undefined);
    if (checkOrdinaryExport) {
      await fixture.refreshFixtureLogin(peer);
      for (const [account, wine] of [
        [owner, ordinaryWine],
        [peer, otherAccountWine],
      ]) {
        const response = await fixture.rest(account, "/wines", {
          user_id: account.id,
          wine_name: wine,
          is_public: false,
        });
        assert.equal(response.status, 201);
      }
    }

    async function routeFixture(route, account) {
      const request = route.request();
      const url = new URL(request.url());
      try {
        if (checkOrdinaryExport && url.href === ordinaryExportUrl) {
          const headers = await request.allHeaders();
          assert.equal(headers.origin, base);
          if (request.method() === "OPTIONS")
            return await route.fulfill({
              status: 204,
              headers: {
                "access-control-allow-origin": base,
                "access-control-allow-methods": "POST,OPTIONS",
                "access-control-allow-headers": "authorization,apikey,content-type,x-client-info",
              },
            });
          assert.equal(request.method(), "POST");
          assert.equal(headers.apikey, key);
          assert.equal(fixture.browserOwner(headers.authorization?.slice(7)), account.id);
          const response = await fixture.exportAccount(account, (name) =>
            enabledExportScopes.has(name) ? "true" : undefined,
          );
          return await route.fulfill(await asRouteResponse(response));
        }
        if (url.origin !== gate) return await fixture.route(route);
        assert.ok(
          (["/api/dev11/journal", "/api/dev11/export"].includes(url.pathname) ||
            (eraseAccount && url.pathname === "/api/dev11/account-erasure")) &&
            !url.search,
        );
        const headers = await request.allHeaders();
        const fault =
          privateTransportFault &&
          journalPost(request, privateTransportFault.path, privateTransportFault.action)
            ? privateTransportFault
            : undefined;
        if (request.method() === "POST") {
          assert.equal(fixture.browserOwner(headers.authorization?.slice(7)), account.id);
          if (fault && !fault.afterQueue) {
            interruptedPrivatePosts++;
            return await route.abort("connectionrefused");
          }
        }
        const reply = await fetch(address(bridge) + url.pathname, {
          method: request.method(),
          redirect: "error",
          headers: {
            Origin: base,
            ...(viewerProof ? { [privateJournalViewerHeader]: viewerProof } : {}),
            ...Object.fromEntries(
              Object.entries(headers).filter(([name]) =>
                [
                  "authorization",
                  "content-type",
                  "access-control-request-headers",
                  "access-control-request-method",
                ].includes(name),
              ),
            ),
          },
          body: request.postDataBuffer() ?? undefined,
        });
        if (fault?.afterQueue) {
          assert.equal(url.pathname, "/api/dev11/account-erasure");
          assert.equal(reply.status, 202);
          assert.deepEqual(await reply.json(), { complete: false, queued: true });
          interruptedPrivatePosts++;
          return await route.abort("connectionreset");
        }
        await route.fulfill(await asRouteResponse(reply));
      } catch {
        report.browserFixtureFailures = (report.browserFixtureFailures ?? 0) + 1;
        await route.abort().catch(() => {});
      }
    }

    if (webview) {
      await verifyPrivateJournalWebView({
        base,
        gate,
        fixtureApi,
        owner,
        peer,
        report,
        maintenance,
        exportFixture,
        viewerProof,
        bridgeOrigin: address(bridge),
        routeFixture,
      });
      return;
    }

    const { chromium } = await import(
      pathToFileURL(
        join(
          process.env.USERPROFILE,
          ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs",
        ),
      ).href
    );
    proxy = await listen(
      createServer((_request, response) => {
        response.writeHead(403, { "x-fixture": "network-denied" });
        response.end();
      }),
    );
    proxy.on("connect", (_request, socket) => socket.destroy());
    browser = await chromium.launch({
      headless: true,
      proxy: { server: address(proxy), bypass: "<-loopback>" },
    });
    const probe = await browser.newPage();
    assert.equal(
      await (await probe.goto(base + "/api/health")).headerValue("x-fixture"),
      "network-denied",
    );
    await probe.close();

    async function withInterruptedPrivatePost(
      view,
      path,
      action,
      button,
      error,
      { afterQueue = false } = {},
    ) {
      const before = interruptedPrivatePosts;
      privateTransportFault = { path, action, afterQueue };
      try {
        const [failed] = await Promise.all([
          view.waitForEvent("requestfailed", {
            predicate: (request) => journalPost(request, path, action),
          }),
          button.click(),
        ]);
        assert.equal(
          failed.failure()?.errorText,
          afterQueue ? "net::ERR_CONNECTION_RESET" : "net::ERR_CONNECTION_REFUSED",
        );
        await error.waitFor();
        assert.equal(interruptedPrivatePosts, before + 1);
        assert.equal(await view.evaluate(() => navigator.onLine), true);
        assert.equal((await fetch(base + "/api/health")).status, 200);
      } finally {
        privateTransportFault = undefined;
      }
    }

    async function login(account, width) {
      const context = await browser.newContext({
        serviceWorkers: "block",
        timezoneId: "UTC",
        viewport: { width, height: 844 },
        acceptDownloads: true,
      });
      await context.addInitScript(() => localStorage.setItem("lang", "sv"));
      await context.route("**/*", (route) => routeFixture(route, account));
      const page = await context.newPage();
      page.setDefaultTimeout(45000);
      page.on("pageerror", () => {
        report.browserPageErrors = (report.browserPageErrors ?? 0) + 1;
      });
      const isPasswordGrant = (request) => {
        const url = new URL(request.url());
        return (
          request.method() === "POST" &&
          url.origin === fixtureApi &&
          url.pathname === "/auth/v1/token" &&
          url.search === "?grant_type=password"
        );
      };
      report.browserLoginGrantRequested = false;
      report.browserLoginGrantFailed = false;
      report.browserLoginGrantStatus = 0;
      page.on("request", (request) => {
        if (isPasswordGrant(request)) report.browserLoginGrantRequested = true;
      });
      page.on("requestfailed", (request) => {
        if (isPasswordGrant(request)) report.browserLoginGrantFailed = true;
      });
      page.on("response", (response) => {
        if (isPasswordGrant(response.request())) report.browserLoginGrantStatus = response.status();
      });
      report.phase = "browser_load_login";
      const loginResponse = await page.goto(base + "/login", { waitUntil: "domcontentloaded" });
      assert.equal(loginResponse.status(), 200);
      report.phase = "browser_wait_for_login_hydration";
      // The login form switches from English to the stored Swedish locale after React mounts.
      const submit = page.getByRole("button", { name: "Logga in", exact: true });
      await submit.waitFor();
      await page.locator("#email").fill(account.email);
      await page.locator("#password").fill(account.password);
      report.phase = "browser_submit_login";
      const previousLogins = report.realFixtureLogins ?? 0;
      const [grant] = await Promise.all([
        page.waitForResponse((response) => isPasswordGrant(response.request())),
        submit.click().then(() => {
          report.phase = "browser_wait_for_password_grant";
        }),
      ]);
      assert.equal(grant.status(), 200);
      assert.equal(report.realFixtureLogins, previousLogins + 1);
      report.phase = "browser_wait_for_login_navigation";
      await page.waitForURL(
        (url) => url.origin === base && ["/", "/onboarding"].includes(url.pathname),
      );
      report.phase = "browser_open_journal";
      await page.goto(base + "/kitchen", { waitUntil: "domcontentloaded" });
      await page
        .getByRole("combobox", { name: "Fler vyer i köket" })
        .selectOption("private-journal");
      return { context, page, panel: page.getByRole("region", { name: "Mål och mätningar" }) };
    }

    report.phase = "mobile_web_goal_journal";
    const { context, page, panel } = await login(owner, 360);
    report.phase = "browser_separate_opt_ins";
    const goal = panel.getByRole("region", { name: "Måltidsmål" });
    const journal = panel.getByRole("region", { name: "Privat ketonjournal" });
    const enableGoal = goal.getByRole("button", { name: "Aktivera måltidsmål" });
    const enableJournal = journal.getByRole("button", { name: "Aktivera journal" });
    await enableGoal.waitFor();
    assert.equal(await enableGoal.isDisabled(), true);
    assert.equal(await enableJournal.isDisabled(), true);
    const goalChoice = goal.getByRole("checkbox");
    const journalChoice = journal.getByRole("checkbox");
    const notice = panel.getByRole("region", { name: "Innan du väljer" });
    report.phase = "browser_preconsent_disclosure";
    assert.equal(
      await notice.getByText(/Resten av WineSnap fungerar även om du avstår/).isVisible(),
      true,
    );
    assert.equal(await notice.getByText(/sju dagar från kopieringen/).isVisible(), true);
    assert.equal(await notice.getByText(/Filen är inte krypterad i sig/).isVisible(), true);
    assert.equal(await goal.getByText(/inte med vad du faktiskt har ätit/).isVisible(), true);
    assert.equal(await journal.getByText(/90 dagar från mättiden/).isVisible(), true);
    for (const choice of [goalChoice, journalChoice]) {
      assert.equal(await choice.isChecked(), false);
      assert.ok(
        await choice.evaluate((node) => {
          const ids = node.getAttribute("aria-describedby")?.split(/\s+/) ?? [];
          return (
            ids.length === 4 &&
            ids.every((id) => {
              const description = document.getElementById(id);
              return (
                description?.getClientRects().length &&
                description.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING
              );
            })
          );
        }),
      );
    }
    const details = notice.locator("summary");
    await details.focus();
    await details.press("Enter");
    await notice.getByText(/En teknisk kontokoppling finns kvar/).waitFor();
    for (const [width, height] of [
      [320, 760],
      [1280, 900],
    ]) {
      await page.setViewportSize({ width, height });
      assert.ok(
        await panel.evaluate(
          (node) =>
            node.scrollWidth <= node.clientWidth + 1 &&
            document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
      await page.screenshot({
        path: join(directory, `synthetic-notice-${width}.png`),
        fullPage: true,
        style: ".pilot-nav { visibility: hidden; }",
      });
    }
    await page.setViewportSize({ width: 360, height: 844 });
    await details.press("Enter");
    await goalChoice.focus();
    await goalChoice.press("Space");
    assert.equal(await goalChoice.isChecked(), true);
    assert.equal(await journalChoice.isChecked(), false);
    assert.equal(await enableJournal.isDisabled(), true);
    report.preconsentDisclosurePassed = true;
    report.phase = "browser_goal_comparison";
    await enableGoal.click();
    await goal.getByLabel("Tillgängliga kolhydrater (g)").fill("41,53");
    await goal.getByLabel("Period").selectOption("day");
    await goal.getByRole("button", { name: "Spara mål" }).click();
    await goal.getByText("Ingen verifierad dagssumma att jämföra med.").waitFor();
    assert.equal(await enableJournal.isDisabled(), true);
    await goal.getByLabel("Period").selectOption("meal");
    await goal.getByRole("button", { name: "Spara mål" }).click();
    await goal
      .getByLabel("Jämför en receptportion")
      .selectOption({ label: "Syntetiskt provrecept" });
    await goal
      .getByText("Jämförelsen väntar på kompletta mängder och kolhydratunderlag.")
      .waitFor();

    stage("browser_enable_readings");
    await journal.getByRole("checkbox").check();
    await enableJournal.click();
    stage("browser_fill_reading_value");
    await journal.getByLabel("Avläst värde (mmol/L)").fill("7,381");
    stage("browser_fill_reading_time");
    await journal
      .getByLabel("Mättid")
      .fill(new Date(Date.now() - 120000).toISOString().slice(0, 19));
    stage("browser_save_reading");
    const [savedReading] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url() === gate + "/api/dev11/journal" &&
          response.request().method() === "POST" &&
          response.request().postDataJSON().action === "addReading",
      ),
      journal.getByRole("button", { name: "Spara mätvärde" }).click(),
    ]);
    report.browserReadingSaveStatus = savedReading.status();
    assert.equal(savedReading.status(), 200);
    await journal.getByText("7,381 mmol/L", { exact: true }).waitFor();
    stage("browser_switch_reading_method");
    await journal.getByRole("radio", { name: "Utandning" }).check();
    await journal.getByText("Inga sparade mätvärden för metoden.").waitFor();
    assert.equal(await journal.getByText("7,381 mmol/L").count(), 0);
    await journal.getByRole("radio", { name: "Blod" }).check();
    stage("browser_export_first_reading");
    let browserDownloads = 0;
    const countDownload = () => browserDownloads++;
    page.on("download", countDownload);
    async function verifyProtectedExport(view, section, priorFile) {
      const before = browserDownloads;
      const [response] = await Promise.all([
        view.waitForResponse(
          (response) =>
            response.url() === gate + "/api/dev11/export" && response.request().method() === "POST",
        ),
        section.getByRole("button", { name: "Exportera privata uppgifter" }).click(),
      ]);
      assert.equal(response.status(), 200);
      assert.match(response.headers()["cache-control"], /no-store/);
      assert.equal(response.headers()["content-disposition"], undefined);
      const receipt = await response.json();
      assert.deepEqual(Object.keys(receipt), ["file"]);
      await section.getByRole("status").filter({ hasText: receipt.file }).waitFor();
      const data = await exportFixture.read(receipt.file, { priorFile });
      assert.equal(data.version, 1);
      assert.equal(data.readings.length, 1);
      assert.equal(data.readings[0].reading.unit, "mmol/L");
      assert.equal(data.readings[0].reading.value, "7.381");
      assert.equal(browserDownloads, before);
      return receipt.file;
    }
    const initialExportFile = await verifyProtectedExport(page, panel);
    report.protectedLocalExportPassed = true;
    if (eraseAccount) {
      async function rereadAfterInterruption() {
        const [read] = await Promise.all([
          page.waitForResponse((response) => journalPost(response.request(), "journal", "read")),
          panel.getByRole("button", { name: "Läs om", exact: true }).click(),
        ]);
        assert.equal(read.status(), 200);
        assert.equal((await read.json()).state.readingsChoice.enabled, true);
        await journal.getByText("7,381 mmol/L", { exact: true }).waitFor();
      }
      await page.setViewportSize({ width: 320, height: 760 });
      stage("browser_export_private_connection_refused");
      const lastExportCalls = report.browserExportUpstreamCalls;
      await withInterruptedPrivatePost(
        page,
        "export",
        "export",
        panel.getByRole("button", { name: "Exportera privata uppgifter" }),
        panel.getByRole("alert").filter({ hasText: "Exporten kunde inte bekräftas" }),
      );
      assert.equal(report.browserExportUpstreamCalls, lastExportCalls);
      assert.equal(await panel.getByText(initialExportFile).count(), 0);
      assert.equal(await journal.getByText("7,381 mmol/L").count(), 0);
      assert.equal(browserDownloads, 0);
      await exportFixture.read(initialExportFile);
      await rereadAfterInterruption();
      report.interruptedExportUnconfirmedAndNoNewFile = true;

      stage("browser_withdrawal_private_connection_refused");
      let disables = 0;
      const countDisables = (request) => {
        if (journalPost(request, "journal", "disable")) disables++;
      };
      page.on("request", countDisables);
      try {
        await withInterruptedPrivatePost(
          page,
          "journal",
          "disable",
          journal.getByRole("button", { name: "Stäng av och radera journalen" }),
          panel.getByRole("alert").filter({ hasText: "Ändringen kunde inte bekräftas" }),
        );
        assert.equal(await panel.getByText("7,381 mmol/L").count(), 0);
        assert.equal(await panel.getByText("Avstängt", { exact: true }).count(), 0);
        assert.equal(await enableJournal.count(), 0);
        await rereadAfterInterruption();
        assert.equal(disables, 1);
      } finally {
        page.off("request", countDisables);
      }
      report.interruptedWithdrawalUnconfirmedAndNotReplayed = true;
    }
    const clientStores = await page.evaluate(async () => ({
      local: JSON.stringify(localStorage),
      session: JSON.stringify(sessionStorage),
      cachedHealth: (
        await Promise.all(
          (await caches.keys()).map(async (name) =>
            (await (await caches.open(name)).keys()).some((request) =>
              request.url.includes("/api/dev11"),
            ),
          ),
        )
      ).some(Boolean),
    }));
    assert.ok(
      !clientStores.local.includes("7.381") &&
        !clientStores.session.includes("7.381") &&
        !clientStores.cachedHealth,
    );
    for (const [width, height] of [
      [320, 760],
      [1280, 900],
    ]) {
      await page.setViewportSize({ width, height });
      const noOverflow = await panel.evaluate(
        (node) =>
          node.scrollWidth <= node.clientWidth + 1 &&
          document.documentElement.scrollWidth <= innerWidth + 1,
      );
      assert.equal(noOverflow, true);
      await page.screenshot({
        path: join(directory, "synthetic-" + width + ".png"),
        fullPage: true,
      });
    }
    report.mobileAndDesktopLayoutPassed = true;

    report.phase = "browser_offline_tab_and_account";
    await context.setOffline(true);
    await panel.getByText("Den privata vyn fungerar bara online på den här datorn.").waitFor();
    assert.equal(await journal.getByText("7,381 mmol/L").count(), 0);
    await context.setOffline(false);
    await journal.getByText("7,381 mmol/L", { exact: true }).waitFor();

    await page.setViewportSize({ width: 320, height: 760 });
    const goalGrams = goal.getByLabel("Tillgängliga kolhydrater (g)");
    async function checkHiddenContent(event, resultKey) {
      await goalGrams.fill("83,46");
      const visibility = await panel.evaluate((node, event) => {
        const current = () => ({
          reading: node.textContent.includes("7,381 mmol/L"),
          draft: [...node.querySelectorAll("input")].some((input) => input.value === "83,46"),
        });
        const before = current();
        if (event === "pagehide") {
          window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
        } else {
          Object.defineProperty(document, "hidden", { configurable: true, value: true });
          try {
            document.dispatchEvent(new Event("visibilitychange"));
          } finally {
            delete document.hidden;
          }
        }
        return { before, after: current() };
      }, event);
      assert.deepEqual(visibility.before, { reading: true, draft: true });
      report[resultKey] = !visibility.after.reading && !visibility.after.draft;
      assert.equal(report[resultKey], true);
    }
    async function readOnReturn(event) {
      const [read] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url() === gate + "/api/dev11/journal" &&
            response.request().method() === "POST" &&
            response.request().postDataJSON().action === "read",
        ),
        page.evaluate((event) => {
          if (event === "pageshow")
            window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
          else document.dispatchEvent(new Event("visibilitychange"));
        }, event),
      ]);
      assert.equal(read.status(), 200);
    }
    report.phase = "browser_private_values_on_hidden_tab";
    await checkHiddenContent("visibilitychange", "privateValuesClearedBeforeHiddenEventReturned");
    await readOnReturn("visibilitychange");
    await journal.getByText("7,381 mmol/L", { exact: true }).waitFor();
    assert.notEqual(await goalGrams.inputValue(), "83,46");
    report.phase = "browser_private_values_at_pagehide";
    await checkHiddenContent("pagehide", "privateValuesClearedBeforePageHideReturned");

    const paused = "Dina värden är tillfälligt dolda i väntan på lokalt underhåll.";
    if (maintenance) {
      report.phase = "browser_maintenance_pause";
      await maintenance.hold();
    }
    report.phase = "browser_persisted_page_revalidation";
    await readOnReturn("pageshow");
    if (maintenance) {
      await panel.getByText(paused).waitFor();
      assert.equal(await journal.getByText("7,381 mmol/L").count(), 0);
    } else {
      await journal.getByText("7,381 mmol/L", { exact: true }).waitFor();
      assert.notEqual(await goalGrams.inputValue(), "83,46");
    }
    report.persistedPageRevalidated = true;

    const other = await context.newPage();
    other.setDefaultTimeout(45000);
    if (maintenance) {
      stage("browser_profile_rights_while_held");
      await other.setViewportSize({ width: 320, height: 760 });
      other.on("download", countDownload);
      let privateProfileRequests = 0;
      other.on("request", (request) => {
        if (new URL(request.url()).pathname.startsWith("/api/dev11/")) privateProfileRequests++;
      });
      const profile = await other.goto(base + "/me", { waitUntil: "domcontentloaded" });
      assert.equal(profile.status(), 200);
      const link = other.getByRole("link", {
        name: "Måltidsmål och ketonjournal: export och radering",
      });
      await link.waitFor();
      assert.equal(await link.getAttribute("href"), "/kitchen#private-journal");
      const standard = other.getByRole("button", {
        name: "Exportera övriga kontouppgifter",
        exact: true,
      });
      assert.equal(await standard.isVisible(), true);
      assert.equal(privateProfileRequests, 0);
      assert.equal(await other.getByText("7,381 mmol/L").count(), 0);
      async function verifyOrdinaryProfileExport() {
        const before = privateProfileRequests;
        const [download, response] = await Promise.all([
          other.waitForEvent("download"),
          other.waitForResponse(
            (response) =>
              response.url() === ordinaryExportUrl && response.request().method() === "POST",
          ),
          standard.click(),
        ]);
        await checkOrdinaryDownload(download, owner, recipe, initialExportFile);
        assert.equal(response.status(), 200);
        assert.match(response.headers()["cache-control"], /no-store/);
        assert.equal(privateProfileRequests, before);
        assert.ok(
          await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        );
      }
      if (checkOrdinaryExport) {
        stage("browser_ordinary_export_with_private_journal_held");
        await verifyOrdinaryProfileExport();
        report.ordinaryExportWithoutPrivateDataWhileHeld = true;
      }
      await link.click();
      await other.getByText(paused).waitFor();
      assert.equal(other.url(), base + "/kitchen#private-journal");
      assert.equal(await other.getByText("7,381 mmol/L").count(), 0);
      assert.equal(
        await other.getByRole("button", { name: "Exportera privata uppgifter" }).count(),
        0,
      );
      assert.equal(await other.getByRole("button", { name: "Spara mätvärde" }).count(), 0);
      assert.equal(await other.getByRole("button", { name: "Spara mål" }).count(), 0);
      assert.ok(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await other.screenshot({
        path: join(directory, "synthetic-maintenance-320.png"),
        fullPage: true,
      });
      report.profileRightsLinkReachedPausedJournal = true;

      async function reloadRights(expectedPaused) {
        const [response] = await Promise.all([
          other.waitForResponse(
            (response) =>
              response.url() === gate + "/api/dev11/journal" &&
              response.request().method() === "POST" &&
              response.request().postDataJSON().action === "read",
          ),
          other.getByRole("button", { name: "Läs om", exact: true }).click(),
        ]);
        assert.equal(response.status(), 200);
        assert.match(response.headers()["cache-control"], /no-store/);
        assert.equal((await response.json()).maintenancePaused === true, expectedPaused);
      }
      stage("browser_profile_rights_await_fresh_maintenance");
      const previousExportCalls = report.browserExportUpstreamCalls;
      await maintenance.release();
      await reloadRights(true);
      assert.equal(
        await other.getByRole("button", { name: "Exportera privata uppgifter" }).count(),
        0,
      );
      assert.equal(report.browserExportUpstreamCalls, previousExportCalls);
      stage("browser_profile_rights_export_after_recovery");
      await maintenance.tick();
      await reloadRights(false);
      await other.getByText("7,381 mmol/L", { exact: true }).waitFor();
      await verifyProtectedExport(
        other,
        other.getByRole("region", { name: "Mål och mätningar" }),
        initialExportFile,
      );
      report.profileRightsProtectedExportRecovered = true;

      if (checkOrdinaryExport) {
        stage("browser_ordinary_export_with_private_journal_available");
        await other.goto(base + "/me", { waitUntil: "domcontentloaded" });
        await link.waitFor();
        await verifyOrdinaryProfileExport();
        report.ordinaryExportWithoutPrivateDataWhileAvailable = true;
      }

      // Return to the held case so withdrawal is also verified without access.
      stage("browser_profile_rights_reopen_held_journal");
      await maintenance.hold();
      if (checkOrdinaryExport) await link.click();
      else await other.reload({ waitUntil: "domcontentloaded" });
      await other.getByText(paused).waitFor();
    } else await other.goto(base + "/kitchen#private-journal");
    stage("browser_withdrawal_response");
    const [withdrawal] = await Promise.all([
      other.waitForResponse(
        (response) =>
          response.url() === gate + "/api/dev11/journal" &&
          response.request().method() === "POST" &&
          response.request().postDataJSON().action === "disable",
      ),
      other.getByRole("button", { name: "Stäng av och radera journalen" }).click(),
    ]);
    assert.equal(withdrawal.status(), 200);
    const revoked = await withdrawal.json();
    assert.equal(revoked.maintenancePaused === true, Boolean(maintenance));
    assert.equal(revoked.state.readingsChoice.enabled, false);
    assert.equal(revoked.state.readings.length, 0);
    report.browserWithdrawalResponseConfirmed = true;
    stage("browser_withdrawal_same_tab");
    if (maintenance)
      await other
        .getByRole("region", { name: "Privat ketonjournal" })
        .getByText("Avstängt")
        .waitFor();
    stage("browser_withdrawal_other_tab");
    await page.bringToFront();
    if (maintenance) {
      await panel.getByText(paused).waitFor();
      await journal.getByText("Avstängt").waitFor();
      report.maintenancePausedMobileWithdrawalPassed = true;
    } else await enableJournal.waitFor();
    assert.equal(await journal.getByText("7,381 mmol/L").count(), 0);
    if (maintenance?.supersedeNotice) {
      stage("browser_superseded_choice_withdrawal");
      await maintenance.supersedeNotice();
      await other.reload({ waitUntil: "domcontentloaded" });
      await other
        .getByText("Målet är spärrat eftersom valet gäller en äldre informationstext.")
        .waitFor();
      assert.equal(await other.getByRole("button", { name: "Spara mål", exact: true }).count(), 0);
      assert.equal(
        await other
          .getByRole("button", { name: "Exportera privata uppgifter", exact: true })
          .count(),
        0,
      );
      const [oldChoice] = await Promise.all([
        other.waitForResponse(
          (response) =>
            response.url() === gate + "/api/dev11/journal" &&
            response.request().method() === "POST" &&
            response.request().postDataJSON().action === "disable",
        ),
        other.getByRole("button", { name: "Stäng av och radera målet", exact: true }).click(),
      ]);
      assert.equal(oldChoice.status(), 200);
      const cleared = await oldChoice.json();
      assert.equal(cleared.state.goalChoice.enabled, false);
      assert.equal(cleared.state.goal, null);
      report.supersededChoiceWithdrawalPassed = true;
    }
    if (eraseAccount) {
      stage("browser_account_erasure_private_connection_refused");
      await other.goto(base + "/me", { waitUntil: "domcontentloaded" });
      await other.getByRole("button", { name: "Radera mitt konto", exact: true }).click();
      const dialog = other.getByRole("alertdialog");
      await dialog.getByRole("checkbox", { name: "Jag vill genomföra åtgärden" }).check();
      const erase = dialog.getByRole("button", { name: "Radera kontot", exact: true });
      let otherErasureRequests = 0;
      const countOrdinaryErasureRequests = (request) => {
        if (
          request.method() === "POST" &&
          [
            "/api/privacy/privacy-controls",
            "/functions/v1/privacy-controls",
            "/rest/v1/rpc/request_account_erasure",
            "/auth/v1/logout",
          ].includes(new URL(request.url()).pathname)
        )
          otherErasureRequests++;
      };
      other.on("request", countOrdinaryErasureRequests);
      let acceptedOperation;
      try {
        assert.equal(typeof erasureOperation, "function");
        const assertUnconfirmedErasure = async () => {
          assert.equal(otherErasureRequests, 0);
          assert.equal(
            await other.getByText("Raderingen är begärd och fortsätter i bakgrunden.").count(),
            0,
          );
          assert.equal(await other.getByText("Kontot är raderat.", { exact: true }).count(), 0);
          assert.equal(other.url(), base + "/me");
        };
        const unconfirmed = dialog
          .getByRole("alert")
          .filter({ hasText: "Åtgärden kunde inte bekräftas" });
        await withInterruptedPrivatePost(
          other,
          "account-erasure",
          "delete_account",
          erase,
          unconfirmed,
        );
        await assertUnconfirmedErasure();
        assert.equal(erasureOperation(), undefined);
        report.interruptedAccountErasureWithoutFallbackOrAcknowledgement = true;

        stage("browser_account_erasure_queue_receipt_lost");
        await withInterruptedPrivatePost(
          other,
          "account-erasure",
          "delete_account",
          erase,
          unconfirmed,
          { afterQueue: true },
        );
        await assertUnconfirmedErasure();
        acceptedOperation = erasureOperation();
        assert.match(acceptedOperation, /^[a-f0-9-]{36}$/);
      } finally {
        other.off("request", countOrdinaryErasureRequests);
      }

      stage("browser_normal_account_erasure");
      const [receipt] = await Promise.all([
        other.waitForResponse(
          (response) =>
            response.url() === gate + "/api/dev11/account-erasure" &&
            response.request().method() === "POST",
        ),
        erase.click(),
      ]);
      assert.equal(receipt.status(), 202);
      assert.deepEqual(await receipt.json(), { complete: false, queued: true });
      assert.equal(erasureOperation(), acceptedOperation);
      await other
        .getByText("Raderingen är begärd och fortsätter i bakgrunden.", { exact: true })
        .waitFor();
      report.profileRequestedNativeErasure = true;
      report.lostErasureReceiptRecoveredSameOperation = true;
    }
    await context.close();
    const noAccess = await login(peer, 390);
    await noAccess.panel
      .getByText(
        "Den privata vyn är inte tillgänglig för det här kontot eller den här anslutningen.",
      )
      .waitFor();
    assert.equal(await noAccess.panel.locator("input").count(), 0);
    await noAccess.context.close();
    assert.equal(
      (report.browserPageErrors ?? 0) +
        (report.browserFixtureFailures ?? 0) +
        (report.externalRequests ?? 0) +
        (report.mutations ?? 0),
      0,
    );
    report.isolatedBrowserPassed = true;
  } finally {
    if (browser)
      await browser.close().catch(() => {
        cleanup = false;
      });
    for (const server of [bridge, upstream, proxy])
      await stop(server).catch(() => {
        cleanup = false;
      });
    if (exportFixture)
      await exportFixture.close().catch(() => {
        cleanup = false;
      });
    if (web?.pid && web.exitCode === null && web.signalCode === null) {
      const ended = once(web, "exit");
      web.kill();
      await ended.catch(() => {
        cleanup = false;
      });
    }
    report.browserCleanupPassed = cleanup;
    assert.equal(cleanup, true);
  }
}
