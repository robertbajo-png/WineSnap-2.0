import { once } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { openDev11Loopback, privateJournalViewerHeader } from "./owned-dev11-loopback.mjs";

const proof = "a".repeat(64);
const viewerProof = "b".repeat(64);
const origin = "http://127.0.0.1:5291";

describe("optional private journal viewer boundary", () => {
  it("refuses an ambiguous or malformed configured proof", async () => {
    for (const invalid of [proof, "short", [viewerProof], null]) {
      await expect(
        openDev11Loopback({ proof, viewerProof: invalid, localHandler: vi.fn(), port: 0 }),
      ).rejects.toThrow("pinned loopback boundary");
    }
  });

  it("does not reach Auth or forward the viewer proof without a matching viewer", async () => {
    const handler = vi.fn(async (request) => {
      expect(request.headers.get(privateJournalViewerHeader)).toBeNull();
      expect(request.headers.get("x-winesnap-dev11-proof")).toBe(proof);
      return Response.json({ synthetic: true });
    });
    const server = await openDev11Loopback({
      proof,
      viewerProof,
      localHandler: handler,
      pageOrigin: origin,
      port: 0,
    });
    const url = `http://127.0.0.1:${server.address().port}/api/dev11/journal`;
    const request = (value) =>
      fetch(url, {
        method: "POST",
        headers: {
          origin,
          authorization: `Bearer ${"synthetic".repeat(3)}`,
          "content-type": "application/json",
          ...(value === undefined ? {} : { [privateJournalViewerHeader]: value }),
        },
        body: '{"action":"read"}',
      });
    try {
      expect((await request()).status).toBe(404);
      expect((await request("c".repeat(64))).status).toBe(404);
      expect(handler).not.toHaveBeenCalled();
      expect(await (await request(viewerProof)).json()).toEqual({ synthetic: true });
      expect(handler).toHaveBeenCalledTimes(1);
    } finally {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    }
  });
});
