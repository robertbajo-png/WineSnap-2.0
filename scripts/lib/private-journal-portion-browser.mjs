import assert from "node:assert/strict";
import { once } from "node:events";
import { realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const site = "https://winesnap-portion-fixture.invalid";
const root = fileURLToPath(new URL("../../", import.meta.url));
const entry = fileURLToPath(new URL("../fixtures/private-journal-portion.tsx", import.meta.url));

export async function selectFixturePortion(versions) {
  assert.equal(versions.length, 2);
  assert.ok(!/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(await realpath(tmpdir())));
  const bundle = await build({
    root,
    configFile: false,
    envFile: false,
    envPrefix: "WINESNAP_SYNTHETIC_PORTION_ONLY_",
    publicDir: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    plugins: [react()],
    build: {
      target: "esnext",
      lib: { entry, formats: ["es"], fileName: "portion", cssFileName: "portion" },
      write: false,
    },
  });
  const outputs = (Array.isArray(bundle) ? bundle : [bundle]).flatMap(({ output }) => output);
  const js = outputs.find((asset) => asset.type === "chunk" && asset.isEntry);
  const css = outputs.find((asset) => asset.type === "asset" && asset.fileName === "portion.css");
  assert.ok(js && css && outputs.length === 2);
  const files = new Map([
    [
      "/",
      {
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html lang="sv"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Syntetiskt receptprov</title><link rel="stylesheet" href="/${css.fileName}"><main id="fixture"></main><script type="module" src="/${js.fileName}"></script></html>`,
      },
    ],
    ["/recipes.json", { contentType: "application/json", body: JSON.stringify(versions) }],
    ["/" + js.fileName, { contentType: "text/javascript", body: js.code }],
    ["/" + css.fileName, { contentType: "text/css", body: css.source }],
  ]);
  const { chromium } = await import(
    pathToFileURL(
      join(
        homedir(),
        ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs",
      ),
    ).href
  );
  const deniedNetwork = createServer((_request, response) => response.writeHead(403).end());
  deniedNetwork.on("connect", (_, socket) => socket.destroy());
  deniedNetwork.on("upgrade", (_, socket) => socket.destroy());
  let browser;
  try {
    deniedNetwork.listen(0, "127.0.0.1");
    await once(deniedNetwork, "listening");
    browser = await chromium.launch({
      headless: true,
      proxy: { server: `http://127.0.0.1:${deniedNetwork.address().port}`, bypass: "<-loopback>" },
    });
    const view = await browser.newPage({
      viewport: { width: 390, height: 844 },
      serviceWorkers: "block",
    });
    view.setDefaultTimeout(12_000);
    const handedOff = [];
    const observed = Promise.withResolvers();
    let errors = 0;
    view.on("pageerror", () => errors++);
    await view.exposeBinding("reportFixturePortion", ({ frame }, ...values) => {
      assert.equal(frame, view.mainFrame());
      assert.equal(frame.url(), site + "/");
      assert.equal(values.length, 1);
      assert.ok(Number.isFinite(values[0]) && values[0] >= 0);
      handedOff.push(values[0]);
      observed.resolve();
    });
    await view.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const file = files.get(url.pathname);
      if (request.method() !== "GET" || url.origin !== site || url.search || !file) {
        if (url.origin !== site || url.pathname !== "/favicon.ico") errors++;
        return route.abort();
      }
      return route.fulfill({
        ...file,
        headers: {
          "cache-control": "no-store",
          "content-security-policy":
            "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:",
        },
      });
    });
    await view.goto(site);
    const action = view.getByRole("button", { name: "Jämför privat" });
    await action.waitFor();
    assert.ok(await action.isDisabled());
    const recipe = view.getByLabel("Recept", { exact: true });
    async function confirmPortion() {
      await view.getByText("Ingrediensunderlag", { exact: true }).click();
      await view.getByLabel("Livsmedelsreferens").selectOption("manual");
      await view.getByLabel("Produkt och etikett ingredient-0").fill("Syntetisk etikett");
      await view.getByLabel("Kolhydratdefinition ingredient-0").selectOption("US");
      await view.getByLabel("Kolhydrater per 100 g ingredient-0").fill("48.125");
      await view.getByLabel("Vikten gäller").selectOption("as_sold");
      const confirmation = view.getByLabel(
        "Jag har kontrollerat referens, form och ätlig gramvikt",
      );
      await confirmation.check();
      assert.ok(await action.isDisabled());
      await view.getByLabel("Fiber per 100 g ingredient-0").fill("5");
      assert.ok(await action.isDisabled());
      await confirmation.check();
      assert.ok(await action.isEnabled());
    }
    await confirmPortion();
    await recipe.selectOption(versions[1].id);
    assert.ok(await action.isDisabled());
    await recipe.selectOption(versions[0].id);
    assert.ok(await action.isDisabled());
    await confirmPortion();
    assert.deepEqual(handedOff, []);
    await action.click();
    let timer;
    try {
      await Promise.race([
        observed.promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("No synthetic portion handoff")), 5_000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    assert.deepEqual(handedOff, [43.125]);
    assert.equal(errors, 0);
    assert.ok(!(await view.locator("main").innerText()).includes("inom ditt måltidsmål"));
    return handedOff[0];
  } finally {
    try {
      await browser?.close();
    } finally {
      if (deniedNetwork.listening) {
        const closed = once(deniedNetwork, "close");
        deniedNetwork.close();
        deniedNetwork.closeAllConnections();
        await closed;
      }
    }
  }
}
