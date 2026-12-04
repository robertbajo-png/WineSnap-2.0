import { createServer } from "node:http";
import {
  prepareWindowsPrivateJournalExportWriter,
  privateJournalExportName,
  privateJournalReplyLimit,
} from "./owned-private-journal-export.mjs";

export const privateJournalOrigin = "http://127.0.0.1:5218";
export const privateJournalViewerHeader = "x-winesnap-viewer-proof";
const paths = new Set(["/api/dev11/journal", "/api/dev11/export"]);
const erasurePath = "/api/dev11/account-erasure";
const allowedHeaders = new Set(["authorization", "content-type"]);
const loopbackOrigin = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;

async function readReply(response) {
  if (!response.body) throw new Error("Missing private journal response");
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, bytes);
      bytes += value.length;
      if (bytes > privateJournalReplyLimit) throw new Error("Private journal response too large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function isExportReply(response, bytes) {
  if (response.headers.get("content-type")?.split(";")[0] !== "application/json") return false;
  const document = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  return (
    document?.version === 1 &&
    Object.keys(document).length === 3 &&
    Object.hasOwn(document, "goal") &&
    Array.isArray(document.readings) &&
    document.readings.length <= 600
  );
}

export async function openDev11Loopback({
  proof,
  upstream,
  localHandler,
  pageOrigin = "http://127.0.0.1:5212",
  port = 5218,
  writeExport,
  eraseAccount,
  viewerProof,
}) {
  const destination =
    upstream ?? (localHandler === undefined ? "http://127.0.0.1:5212" : undefined);
  if (
    !/^[a-f0-9]{64}$/.test(proof) ||
    (viewerProof !== undefined &&
      (typeof viewerProof !== "string" ||
        !/^[a-f0-9]{64}$/.test(viewerProof) ||
        viewerProof === proof)) ||
    !loopbackOrigin.test(pageOrigin) ||
    (eraseAccount !== undefined && typeof eraseAccount !== "function") ||
    (localHandler === undefined
      ? !loopbackOrigin.test(destination)
      : typeof localHandler !== "function" || upstream !== undefined)
  )
    throw new Error("Private journal requires a pinned loopback boundary");
  const server = createServer({ requestTimeout: 10000, headersTimeout: 5000 }, (req, res) => {
    const erasureRequest = req.url === erasurePath && typeof eraseAccount === "function";
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Vary", "Origin");
    const end = (status) => {
      res.writeHead(status);
      res.end();
    };
    if (
      req.socket.remoteAddress !== "127.0.0.1" ||
      req.headers.host !== "127.0.0.1:" + server.address()?.port ||
      req.headers.origin !== pageOrigin ||
      (viewerProof !== undefined && req.headers[privateJournalViewerHeader] !== viewerProof) ||
      (!paths.has(req.url) && !erasureRequest)
    )
      return end(404);

    res.setHeader("Access-Control-Allow-Origin", pageOrigin);
    if (req.method === "OPTIONS") {
      const requestedHeaders = (req.headers["access-control-request-headers"] ?? "").split(",");
      if (
        req.headers["access-control-request-method"] !== "POST" ||
        !requestedHeaders.length ||
        requestedHeaders.some((key) => !allowedHeaders.has(key.trim().toLowerCase()))
      )
        return end(403);
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader("Access-Control-Allow-Headers", "authorization, content-type");
      return end(204);
    }
    if (req.method !== "POST") return end(405);
    const auth = req.headers.authorization;
    if (!/^Bearer [a-zA-Z0-9._-]{20,4096}$/.test(auth ?? "")) return end(401);
    if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json") return end(415);
    if (Number(req.headers["content-length"]) > 4096) return end(413);
    const exportRequest = req.url === "/api/dev11/export";
    if (exportRequest && typeof writeExport !== "function") return end(503);
    const client = new AbortController();
    const signal = AbortSignal.any([
      client.signal,
      AbortSignal.timeout(exportRequest ? 40000 : 20000),
    ]);
    res.on("close", () => client.abort());
    void (async () => {
      try {
        let bytes = 0;
        const chunks = [];
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > 4096) return end(413);
          chunks.push(chunk);
        }
        const body = Buffer.concat(chunks);
        const submit = () => {
          const request = new Request(
            (destination ?? `http://127.0.0.1:${server.address().port}`) + req.url,
            {
              method: "POST",
              headers: {
                Authorization: auth,
                "Content-Type": "application/json",
                "X-WineSnap-Dev11-Proof": proof,
              },
              body,
              cache: "no-store",
              signal,
              redirect: "error",
            },
          );
          if (erasureRequest) return eraseAccount(request);
          return localHandler === undefined ? fetch(request) : localHandler(request);
        };
        const result = await submit();
        if (erasureRequest) {
          if (![200, 202, 204, 400, 401, 403, 404, 503].includes(result.status)) return end(503);
          if (![200, 202, 403].includes(result.status)) {
            await result.body?.cancel();
            return end(result.status);
          }
          const payload = await readReply(result);
          signal.throwIfAborted();
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.writeHead(result.status);
          return res.end(payload);
        }
        if (![200, 400, 401, 403, 404, 409, 429, 503].includes(result.status)) return end(503);
        if (!result.ok) {
          await result.body?.cancel();
          return end(result.status);
        }
        let payload = await readReply(result);
        signal.throwIfAborted();
        if (exportRequest) {
          if (!isExportReply(result, payload)) return end(503);
          let confirmed = false;
          const name = await writeExport(payload, {
            signal,
            async confirm() {
              confirmed = false;
              signal.throwIfAborted();
              const current = await submit();
              if (current.status !== 200) {
                await current.body?.cancel();
                return false;
              }
              const latest = await readReply(current);
              confirmed = isExportReply(current, latest) && latest.equals(payload);
              return confirmed;
            },
          });
          if (!confirmed) return end(409);
          if (typeof name !== "string" || !privateJournalExportName.test(name)) return end(503);
          payload = JSON.stringify({ file: name });
        }
        signal.throwIfAborted();
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.writeHead(result.status);
        res.end(payload);
      } catch {
        if (!res.destroyed && !res.headersSent) end(503);
      }
    })();
  });
  server.setTimeout(45000, (socket) => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      server.off("error", reject);
      resolve();
    });
  });
  return server;
}

export async function openOwnedWindowsDev11Loopback(proof) {
  if (process.platform !== "win32") throw new Error("An owned Windows installation is required");
  const writeExport = await prepareWindowsPrivateJournalExportWriter();
  return openDev11Loopback({ proof, writeExport });
}
