import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { promisify } from "node:util";

const [serial, avd, portArg, ...extra] = process.argv.slice(2);
const port = Number(portArg);
if (
  process.platform !== "win32" ||
  !/^emulator-\d{4,5}$/.test(serial ?? "") ||
  !/^[a-zA-Z0-9._-]{1,60}$/.test(avd ?? "") ||
  !Number.isInteger(port) ||
  port < 1024 ||
  port > 65535 ||
  extra.length
)
  throw new Error("Specify a local Android emulator, its AVD and a viewer port");
const sdk = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  join(process.env.LOCALAPPDATA, "Android/Sdk"),
];
const adb = sdk
  .filter(Boolean)
  .map((root) => join(root, "platform-tools/adb.exe"))
  .find(existsSync);
if (!adb) throw new Error("Existing Android SDK not found");
const run = promisify(execFile);
const host = `127.0.0.1:${port}`;
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const nonce = randomBytes(18).toString("base64");

async function checkDevice() {
  const { stdout } = await run(adb, ["-s", serial, "emu", "avd", "name"], {
    timeout: 5000,
    windowsHide: true,
  });
  if (stdout.split(/\r?\n/)[0].trim() !== avd)
    throw new Error("Expected Android device is unavailable");
}
await checkDevice();
let capture;
function frame() {
  return (capture ??= (async () => {
    await checkDevice();
    const { stdout } = await run(adb, ["-s", serial, "exec-out", "screencap", "-p"], {
      timeout: 6000,
      windowsHide: true,
      encoding: "buffer",
      maxBuffer: 8 * 1024 * 1024,
    });
    if (!stdout.subarray(0, 8).equals(png)) throw new Error("No emulator frame");
    return stdout;
  })().finally(() => {
    capture = undefined;
  }));
}

const html = `<!doctype html>
<html lang="sv"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>WineSnap · Android</title>
<style nonce="${nonce}">
:root{color-scheme:dark;font:14px system-ui;background:#171719;color:#f7f5f2}
*{box-sizing:border-box}body{margin:0;display:grid;grid-template-rows:auto minmax(0,1fr);height:100dvh}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid #3e3a40}
main{min-height:0;display:grid;place-items:center;padding:8px}img{display:block;max-height:100%;max-width:100%;width:auto;height:auto;object-fit:contain}
img:not([src]){visibility:hidden}#state{color:#cbbcb6;text-align:right}strong{font-size:15px}
</style>
<header><strong>WineSnap · Android</strong><span id="state" role="status">Ansluter</span></header>
<main><img id="screen" alt="Android-emulatorns skärm"></main>
<script nonce="${nonce}">
const screen=document.querySelector('#screen'), state=document.querySelector('#state');
let previous;
async function refresh(){
  try{
    if(document.visibilityState==='hidden')return;
    const response=await fetch('/screen.png',{cache:'no-store',headers:{'X-WineSnap-Mirror':'frame'}});
    if(!response.ok)throw Error();
    const image=URL.createObjectURL(await response.blob());
    screen.src=image; if(previous)URL.revokeObjectURL(previous);previous=image;
    state.textContent='Live · skrivskyddad';
  }catch{screen.removeAttribute('src');state.textContent='Ingen bild';}
  finally{setTimeout(refresh,850);}
}
refresh();
</script></html>`;

const server = createServer({ headersTimeout: 5000, requestTimeout: 5000 }, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.socket.remoteAddress !== "127.0.0.1" || req.headers.host !== host || req.method !== "GET")
    return res.writeHead(404).end();
  if (req.url === "/") {
    res.setHeader(
      "Content-Security-Policy",
      `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`,
    );
    return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
  }
  if (req.url !== "/screen.png" || req.headers["x-winesnap-mirror"] !== "frame")
    return res.writeHead(404).end();
  void frame().then(
    (bitmap) => res.writeHead(200, { "Content-Type": "image/png" }).end(bitmap),
    () => res.writeHead(503).end(),
  );
});
server.listen({ host: "127.0.0.1", port, exclusive: true });
