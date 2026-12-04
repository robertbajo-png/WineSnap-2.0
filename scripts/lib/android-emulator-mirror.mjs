import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export async function openAndroidMirror(port, capture) {
  const host = `127.0.0.1:${port}`;
  const nonce = randomBytes(18).toString("base64");
  let reading;
  const frame = () =>
    (reading ??= Promise.resolve()
      .then(capture)
      .then((bytes) => {
        if (bytes.length > 8 * 1024 * 1024 || !bytes.subarray(0, 8).equals(png))
          throw new Error("No emulator frame");
        return bytes;
      })
      .finally(() => {
        reading = undefined;
      }));

  const html = `<!doctype html>
<html lang="sv"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>WineSnap · Android</title>
<style nonce="${nonce}">
:root{color-scheme:dark;font:14px system-ui;background:#171719;color:#f7f5f2}
*{box-sizing:border-box}body{margin:0;display:grid;grid-template-rows:auto minmax(0,1fr);height:100dvh}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid #3e3a40}
main{min-height:0;min-width:0;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center;padding:8px;overflow:hidden}
canvas{display:block;max-height:100%;max-width:100%;width:auto;height:auto;object-fit:contain}canvas[hidden]{display:none}
header strong,#state{white-space:nowrap}#state{color:#cbbcb6;text-align:right}strong{font-size:15px}
@media(max-width:310px){header{flex-direction:column;align-items:flex-start;gap:4px}}
</style>
<header><strong>WineSnap · Android</strong><span id="state" role="status">Ansluter</span></header>
<main><canvas id="screen" role="img" aria-label="WineSnap i Android-emulatorn" hidden></canvas></main>
<script nonce="${nonce}">
const screen=document.querySelector('#screen'), state=document.querySelector('#state');
const context=screen.getContext('2d',{alpha:false});
let hasFrame=false;
async function refresh(){
  try{
    if(document.visibilityState==='hidden')return;
    const response=await fetch('/screen.png',{cache:'no-store',headers:{'X-WineSnap-Mirror':'frame'},signal:AbortSignal.timeout(7000)});
    if(!response.ok)throw Error();
    const bitmap=await createImageBitmap(await response.blob());
    try{
      // Pin the canvas to the first good frame so later captures cannot resize the view.
      if(!hasFrame){screen.width=bitmap.width;screen.height=bitmap.height;}
      const scale=Math.min(screen.width/bitmap.width,screen.height/bitmap.height);
      const width=bitmap.width*scale,height=bitmap.height*scale;
      if(width!==screen.width||height!==screen.height){
        context.fillStyle='#171719';context.fillRect(0,0,screen.width,screen.height);
      }
      context.drawImage(bitmap,(screen.width-width)/2,(screen.height-height)/2,width,height);
      hasFrame=true;screen.hidden=false;
    }finally{bitmap.close();}
    state.textContent='Live · skrivskyddad';
  }catch{state.textContent=hasFrame?'Ansluter igen':'Ingen bild';}
  finally{setTimeout(refresh,850);}
}
refresh();
</script></html>`;

  const server = createServer({ headersTimeout: 5000, requestTimeout: 5000 }, (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (
      req.socket.remoteAddress !== "127.0.0.1" ||
      req.headers.host !== host ||
      req.method !== "GET"
    )
      return res.writeHead(404).end();
    if (req.url === "/") {
      res.setHeader(
        "Content-Security-Policy",
        `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`,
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
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port, exclusive: true }, resolve);
  });
  return () =>
    new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
}
