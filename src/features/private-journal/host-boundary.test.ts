import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { expect, it } from "vitest";
import type { JournalState } from "./domain";
import { createJournalHandler, journalPaths, journalProofHeader } from "./handler.server";

it("keeps a synthetic journal command and export local while the auth server sees only identity requests", async () => {
  const owner = randomUUID();
  const peer = randomUUID();
  const operatorProof = "a".repeat(64);
  const ownerToken = "synthetic-journal-owner-token";
  const peerToken = "synthetic-journal-peer-token";
  const reading = {
    method: "blood",
    unit: "mmol/L",
    value: "654321.123",
    at: new Date(Date.now() - 10_000).toISOString().replace(/\.\d{3}Z$/, "Z"),
  } as const;
  const goalRevision = randomUUID();
  const readingsRevision = randomUUID();
  const stateStamp = randomUUID();
  const memory: JournalState = {
    goalChoice: { enabled: false, revision: goalRevision },
    readingsChoice: { enabled: true, revision: readingsRevision },
    goal: null,
    readings: [],
  };
  const wire: { method?: string; url?: string; bytes: number; hasReadingHeader: boolean }[] = [];
  const authServer = createServer({ requestTimeout: 5000 }, async (request, response) => {
    let bytes = 0;
    for await (const chunk of request) bytes += chunk.length;
    wire.push({
      method: request.method,
      url: request.url,
      bytes,
      hasReadingHeader: JSON.stringify(request.headers).includes(reading.value),
    });
    const identity =
      request.headers.authorization === `Bearer ${ownerToken}`
        ? owner
        : request.headers.authorization === `Bearer ${peerToken}`
          ? peer
          : null;
    response.writeHead(identity ? 200 : 401, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify(identity ? { id: identity, aud: "authenticated" } : { message: "invalid" }),
    );
  });

  try {
    authServer.listen(0, "127.0.0.1");
    await once(authServer, "listening");
    const address = authServer.address();
    assert.ok(address && typeof address !== "string");
    const authOrigin = `http://127.0.0.1:${address.port}`;
    const auth = createClient(authOrigin, "synthetic-publishable-key", {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: {
        fetch: (input, init) => {
          const request = new Request(input, init);
          if (
            request.method !== "GET" ||
            request.url !== authOrigin + "/auth/v1/user" ||
            request.body
          ) {
            throw new Error("Synthetic boundary allows identity only");
          }
          return fetch(request, {
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(3000),
          });
        },
      },
    }).auth;
    let accessCurrent = true;
    const handler = createJournalHandler({
      proof: operatorProof,
      ownerForToken: async (token) => (await auth.getUser(token)).data.user?.id,
      command: async (authenticatedOwner, input) => {
        if (authenticatedOwner !== owner) return { status: 403 };
        if (input.action === "addReading") {
          if (input.revision !== readingsRevision) return { status: 409 };
          memory.readings.push({
            id: randomUUID(),
            revision: randomUUID(),
            reading: input.reading,
          });
        }
        return { status: 200, stamp: stateStamp, state: memory, expiresAt: null };
      },
      confirm: async (actor, stamp) => accessCurrent && actor === owner && stamp === stateStamp,
    });
    const submit = (path: string, token: string, body: object, proof = operatorProof) =>
      handler(
        new Request("http://127.0.0.1" + path, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [journalProofHeader]: proof,
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        }),
      );
    const add = { action: "addReading", reading, revision: readingsRevision };
    const exportCommand = { action: "export", goalRevision, readingsRevision };

    expect((await submit(journalPaths[0], ownerToken, add, "b".repeat(64))).status).toBe(404);
    expect(
      (await submit(journalPaths[0], ownerToken, { ...add, reading: { ...reading, unit: "ppm" } }))
        .status,
    ).toBe(400);
    expect((await submit(journalPaths[0], peerToken, add)).status).toBe(403);
    expect((await submit(journalPaths[0], ownerToken, add)).status).toBe(200);
    expect((await submit(journalPaths[1], peerToken, exportCommand)).status).toBe(403);
    const exported = await submit(journalPaths[1], ownerToken, exportCommand);
    expect(exported.headers.get("Cache-Control")).toContain("no-store");
    expect(await exported.json()).toMatchObject({
      version: 1,
      goal: null,
      readings: [{ reading }],
    });
    accessCurrent = false;
    expect((await submit(journalPaths[1], ownerToken, exportCommand)).status).toBe(409);
    expect(wire).toEqual(
      Array.from({ length: 5 }, () => ({
        method: "GET",
        url: "/auth/v1/user",
        bytes: 0,
        hasReadingHeader: false,
      })),
    );
  } finally {
    if (authServer.listening) {
      await new Promise<void>((resolve, reject) => {
        authServer.close((error) => (error ? reject(error) : resolve()));
        authServer.closeAllConnections();
      });
    }
  }
});
