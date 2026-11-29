import { once } from "node:events";
import { mkdtemp, readFile, readdir, realpath, rmdir, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDev11Loopback } from "./owned-dev11-loopback.mjs";
import {
  createPrivateJournalExportWriter,
  privateJournalExportName,
  privateJournalReplyLimit,
} from "./owned-private-journal-export.mjs";

const pageOrigin = "http://127.0.0.1:5291";
const proof = "a".repeat(64);
const path = "/api/dev11/journal";
const exportPath = "/api/dev11/export";
const origin = (server) => "http://127.0.0.1:" + server.address().port;
async function close(server) {
  if (!server) return;
  const done = once(server, "close");
  server.close();
  server.closeAllConnections();
  await done;
}

function requestExport(bridge) {
  return fetch(origin(bridge) + exportPath, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + "x".repeat(24),
      Origin: pageOrigin,
    },
    body: '{"action":"export"}',
  });
}

async function exportFixture(reply, test, verifyDirectory) {
  const target = await realpath(tmpdir());
  const local = target.toLowerCase().replaceAll("\\", "/");
  expect(local).not.toMatch(/(?:^|\/)onedrive[^/]*(?:\/|$)/);
  for (const key of ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"]) {
    const synced = process.env[key]?.toLowerCase().replaceAll("\\", "/").replace(/\/$/, "");
    if (synced) expect(local === synced || local.startsWith(synced + "/")).toBe(false);
  }
  const directory = await mkdtemp(join(target, "winesnap-journal-export-"));
  const upstream = createServer(reply);
  let bridge;
  try {
    upstream.listen(0, "127.0.0.1");
    await once(upstream, "listening");
    bridge = await openDev11Loopback({
      proof,
      upstream: origin(upstream),
      pageOrigin,
      port: 0,
      ...(verifyDirectory && {
        writeExport: createPrivateJournalExportWriter(directory, verifyDirectory),
      }),
    });
    await test(bridge, directory);
  } finally {
    await close(bridge);
    await close(upstream);
    for (const name of await readdir(directory)) {
      expect(privateJournalExportName.test(name)).toBe(true);
      await unlink(join(directory, name));
    }
    await rmdir(directory);
  }
}

const example = JSON.stringify({
  version: 1,
  goal: { period: "meal", grams: "17.38" },
  readings: [],
});
function sendSnapshot(response, content = example, status = 200) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": 'attachment; filename="fixture.json"',
  });
  response.end(content);
}

describe("private journal loopback boundary", () => {
  it("limits origin, path, method and forwarded headers even for authenticated callers", async () => {
    const seen = [];
    const upstream = createServer((request, response) => {
      seen.push({
        path: request.url,
        protectedHeader: request.headers["x-winesnap-dev11-proof"] === proof,
        cookieStripped: !request.headers.cookie,
      });
      response.setHeader("Set-Cookie", "ignored-fixture-cookie=1");
      response.end("{}");
    });
    upstream.listen(0, "127.0.0.1");
    await once(upstream, "listening");
    let bridge;
    try {
      bridge = await openDev11Loopback({ proof, upstream: origin(upstream), pageOrigin, port: 0 });
      const address = origin(bridge);
      const common = {
        "Content-Type": "application/json",
        Authorization: "Bearer " + "x".repeat(24),
      };
      const wrongOrigin = await fetch(address + path, {
        method: "POST",
        headers: { ...common, Origin: "https://example.invalid" },
        body: "{}",
      });
      expect(wrongOrigin.status).toBe(404);
      expect(wrongOrigin.headers.has("access-control-allow-origin")).toBe(false);
      expect(
        (await fetch(address + path + "?unapproved", { headers: { Origin: pageOrigin } })).status,
      ).toBe(404);
      expect((await fetch(address + path, { headers: { Origin: pageOrigin } })).status).toBe(405);
      const preflight = await fetch(address + path, {
        method: "OPTIONS",
        headers: {
          Origin: pageOrigin,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "authorization,content-type",
        },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe(pageOrigin);
      expect(seen).toEqual([]);
      const good = await fetch(address + path, {
        method: "POST",
        headers: {
          ...common,
          Origin: pageOrigin,
          Cookie: "irrelevant=1",
          "X-WineSnap-Dev11-Proof": "spoofed",
        },
        body: "{}",
      });
      expect(good.status).toBe(200);
      expect(good.headers.has("set-cookie")).toBe(false);
      expect(good.headers.get("cache-control")).toContain("no-store");
      expect(seen).toEqual([{ path, protectedHeader: true, cookieStripped: true }]);
    } finally {
      await close(bridge);
      await close(upstream);
    }
  });

  it("refuses exports without a prepared writer instead of forwarding the raw response", async () => {
    let requests = 0;
    await exportFixture(
      (_request, response) => {
        requests++;
        sendSnapshot(response);
      },
      async (bridge, directory) => {
        const response = await requestExport(bridge);
        expect(response.status).toBe(503);
        expect(await response.text()).toBe("");
        expect(await readdir(directory)).toEqual([]);
        expect(requests).toBe(0);
      },
    );
  });

  it("checks the current authorization again and returns only a filename for a saved copy", async () => {
    let requests = 0;
    let ensured = false;
    await exportFixture(
      (request, response) => {
        requests++;
        expect(request.url).toBe(exportPath);
        expect(request.headers["x-winesnap-dev11-proof"]).toBe(proof);
        if (requests === 2) expect(ensured).toBe(true);
        sendSnapshot(response);
      },
      async (bridge, directory) => {
        const response = await requestExport(bridge);
        expect(response.status).toBe(200);
        expect(response.headers.get("content-disposition")).toBeNull();
        expect(response.headers.get("cache-control")).toContain("no-store");
        const names = await readdir(directory);
        expect(names).toHaveLength(1);
        expect(names[0]).toMatch(privateJournalExportName);
        expect(await response.json()).toEqual({ file: names[0] });
        expect(await readFile(join(directory, names[0]), "utf8")).toBe(example);
        expect(requests).toBe(2);
      },
      async () => {
        ensured = true;
      },
    );
  });

  it.each(["revoked", "changed", "unprotected", "not_owned", "oversized"])(
    "leaves no export file or download body on %s",
    async (reason) => {
      let requests = 0;
      await exportFixture(
        (_request, response) => {
          requests++;
          if (reason === "oversized")
            sendSnapshot(response, "x".repeat(privateJournalReplyLimit + 1));
          else if (reason === "not_owned" || (reason === "revoked" && requests > 1))
            sendSnapshot(response, example, 403);
          else if (reason === "changed" && requests > 1)
            sendSnapshot(response, example.replace("17.38", "27.38"));
          else sendSnapshot(response);
        },
        async (bridge, directory) => {
          const response = await requestExport(bridge);
          expect(response.status).toBe(
            reason === "not_owned" ? 403 : ["changed", "revoked"].includes(reason) ? 409 : 503,
          );
          expect(await response.text()).toBe("");
          expect(await readdir(directory)).toEqual([]);
          expect(requests).toBe(["changed", "revoked"].includes(reason) ? 2 : 1);
        },
        async () => {
          if (reason === "unprotected") throw new Error("Private export ACL refused");
        },
      );
    },
  );

  it.each(["internet.conf", "gated-internet.conf"])(
    "also denies and strips at %s",
    async (name) => {
      const config = await readFile(
        new URL("../../config/owned-windows/" + name, import.meta.url),
        "utf8",
      );
      expect(config).toMatch(/location\s+\^~\s+\/api\/dev11\s+\{\s*return 404;/);
      expect(config).toMatch(/proxy_set_header X-WineSnap-Dev11-Proof "";/);
    },
  );
});
