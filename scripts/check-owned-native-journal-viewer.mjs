import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, realpath, rmdir } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

assert.equal(process.platform, "win32");
assert.equal(process.argv.length, 2);
const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const out = await realpath(join(root, "dist"));
const isLocal = (path) => !/(?:^|[\\/])OneDrive[^\\/]*(?:[\\/]|$)/i.test(path);
assert.equal(out.toLowerCase(), join(root, "dist").toLowerCase());
assert.ok(isLocal(out));
const runtime = join(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies");
const powershell = join(runtime, "native/powershell/pwsh.exe");
const playwright = join(runtime, "node/node_modules/playwright/index.mjs");
assert.ok(isLocal(await realpath(playwright)) && isLocal(await realpath(powershell)));
const { chromium } = await import(pathToFileURL(playwright).href);
const executable = await realpath(chromium.executablePath());
assert.ok(isLocal(executable));
assert.match(
  relative(join(process.env.LOCALAPPDATA, "ms-playwright"), executable),
  /^chromium-\d+\\chrome-win64\\chrome\.exe$/i,
);
const sha = async () =>
  createHash("sha256")
    .update(await readFile(executable))
    .digest("hex");
const executableSha256 = await sha();
const scratch = join(out, "dev11-viewer-fixture-" + randomUUID().replaceAll("-", "").slice(0, 12));
const vault = join(root, "scripts/lib/owned-private-journal-vault.ps1");
const osEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(appdata|localappdata|onedrive|onedriveconsumer|onedrivecommercial|systemroot|temp|tmp|userprofile|windir)$/i.test(
      key,
    ),
  ),
);

function native(code, values) {
  return execFileSync(
    powershell,
    ["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop'; " + code],
    {
      cwd: root,
      env: { ...osEnvironment, ...values },
      windowsHide: true,
      timeout: 25_000,
      maxBuffer: 4096,
      stdio: ["ignore", "pipe", "ignore"],
    },
  ).toString();
}

function observeBrowserTree(pid) {
  assert.ok(Number.isInteger(pid) && pid > 0);
  return JSON.parse(
    native(
      String.raw`
      $pidValue = [int]$env:WSJ_BROWSER_PID
      $browser = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $pidValue" -Property ExecutablePath -OperationTimeoutSec 5
      if ($browser.ExecutablePath -ine $env:WSJ_BROWSER_FILE) { throw 'Fixture process identity unverified.' }
      $ids = @($pidValue); $observed = 0; $unknown = 0; $handlers = 0
      for ($depth=0; $ids.Count -gt 0 -and $depth -lt 4; $depth++) {
        $filter = ($ids | ForEach-Object { "ParentProcessId = $([int]$_)" }) -join ' OR '
        $descendants = @(Get-CimInstance -ClassName Win32_Process -Filter $filter -Property ProcessId, Name, CommandLine -OperationTimeoutSec 5)
        if ($descendants.Count -gt 32) { throw 'Fixture process scope exceeded.' }
        $observed += $descendants.Count
        foreach ($child in $descendants) {
          if ($child.Name -match '^crashpad_handler\.exe$' -or $child.CommandLine -match '(?:^|[\s"])(?:--type=(?:crashpad|fallback-crash)-handler)(?:[\s"]|$)') { $handlers++ }
          elseif (-not $child.CommandLine) { $unknown++ }
        }
        $ids = @($descendants | ForEach-Object ProcessId)
      }
      @{ descendantsObserved=$observed; unreadable=$unknown; crashHandlers=$handlers; scopeComplete=($ids.Count -eq 0) } | ConvertTo-Json -Compress
      `,
      { WSJ_BROWSER_PID: String(pid), WSJ_BROWSER_FILE: executable },
    ),
  );
}

const proxy = createServer((req, res) => {
  const proxied = req.url === `http://127.0.0.1:${proxy.address().port}/probe`;
  res.writeHead(403, { "content-type": "text/plain", "x-fixture": proxied ? "deny" : "other" });
  res.end("Synthetic viewer request refused.");
});
proxy.on("connect", (_, socket) => socket.destroy());
const originalTemp = { TEMP: process.env.TEMP, TMP: process.env.TMP };
let created = false;
let measurements;
async function observe(restricted) {
  const browser = await chromium.launch({
    executablePath: executable,
    headless: true,
    chromiumSandbox: true,
    proxy: { server: `http://127.0.0.1:${proxy.address().port}`, bypass: "<-loopback>" },
    args: [
      "--enable-automation",
      "--disable-quic",
      ...(restricted ? ["--disable-crashpad-for-testing"] : []),
    ],
    ignoreDefaultArgs: restricted ? [] : ["--disable-breakpad"],
    env: { ...osEnvironment, TEMP: scratch, TMP: scratch },
  });
  try {
    const cdp = await browser.newBrowserCDPSession();
    const { arguments: args } = await cdp.send("Browser.getBrowserCommandLine");
    assert.ok(args.includes("--remote-debugging-pipe"));
    assert.ok(!args.some((arg) => arg.startsWith("--remote-debugging-port")));
    assert.ok(args.includes("--disable-background-networking") && args.includes("--disable-sync"));
    assert.equal(args.includes("--disable-crashpad-for-testing"), restricted);
    const profiles = args.filter((arg) => arg.startsWith("--user-data-dir="));
    assert.equal(profiles.length, 1);
    assert.match(
      relative(scratch, await realpath(profiles[0].slice("--user-data-dir=".length))),
      /^playwright_chromiumdev_profile-[a-zA-Z0-9]+$/,
    );
    const page = await browser.newPage({ serviceWorkers: "block", acceptDownloads: false });
    const denied = await page.goto(`http://127.0.0.1:${proxy.address().port}/probe`, {
      timeout: 10_000,
    });
    assert.equal(await denied.headerValue("x-fixture"), "deny");
    await page.setContent("<title>Synthetic viewer check</title>");
    assert.equal(await page.title(), "Synthetic viewer check");
    const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
    const identity = processInfo.filter(({ type }) => type === "browser");
    assert.equal(identity.length, 1);
    return { version: browser.version(), ...observeBrowserTree(identity[0].id) };
  } finally {
    await browser.close();
  }
}

try {
  native(". $env:WSJ_VAULT; $null=New-OwnedJournalDirectory $env:WSJ_SCRATCH", {
    WSJ_VAULT: vault,
    WSJ_SCRATCH: scratch,
  });
  created = true;
  process.env.TEMP = scratch;
  process.env.TMP = scratch;
  proxy.listen({ host: "127.0.0.1", port: 0, exclusive: true });
  await once(proxy, "listening");
  const control = await observe(false);
  const candidate = await observe(true);
  assert.equal(candidate.version, control.version);
  assert.equal(await sha(), executableSha256);
  measurements = { control, candidate };
} finally {
  for (const [name, value] of Object.entries(originalTemp)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  if (proxy.listening) {
    const closed = once(proxy, "close");
    proxy.close();
    proxy.closeAllConnections();
    await closed;
  }
  if (created) {
    assert.equal((await realpath(scratch)).toLowerCase(), scratch.toLowerCase());
    await rmdir(scratch);
  }
}
console.log(
  JSON.stringify({
    synthetic: true,
    executableSha256,
    ...measurements,
    fixtureCleaned: true,
    systemCrashCaptureEvaluated: false,
  }),
);
