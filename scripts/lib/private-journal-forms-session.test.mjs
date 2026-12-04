import { Readable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import {
  createPrivateJournalFormsSession,
  privateJournalFormsFrames,
  watchPrivateJournalFormsAccount,
} from "./private-journal-forms-session.mjs";

const request = (seq = 1, path = "journal", body = { action: "read" }) => ({
  kind: "request",
  seq,
  path,
  body,
});
const send = async (post = vi.fn(), signal) =>
  createPrivateJournalFormsSession({ authorize: async () => true, post, signal });

describe("private Forms session", () => {
  it("only opens after parent admission and refuses requests before launch", async () => {
    const authorize = vi.fn(async () => false);
    const post = vi.fn();
    expect(await createPrivateJournalFormsSession({ authorize, post })).toBeUndefined();
    expect(authorize).toHaveBeenCalledOnce();
    const closed = new AbortController();
    closed.abort();
    expect(
      await createPrivateJournalFormsSession({
        authorize: () => true,
        post,
        signal: closed.signal,
      }),
    ).toBeUndefined();
    const session = await send(post);
    await expect(session.respond(request())).rejects.toThrow("Invalid Forms request");
    expect(() => session.launch("owner", 12)).toThrow();
    expect(post).not.toHaveBeenCalled();
  });

  it("launches once with only the scenario and portion, and rejects replays", async () => {
    const post = vi.fn(async () => Response.json({ state: { synthetic: true } }));
    const session = await send(post);
    expect(session.launch("owner", 24.125)).toEqual({
      kind: "launch",
      protocol: "winesnap-native-forms-fixture-v3",
      step: "owner",
      portionEstimate: 24.125,
    });
    expect(() => session.launch("owner", 24.125)).toThrow("Invalid Forms launch");
    await expect(session.respond(request())).resolves.toEqual({
      kind: "reply",
      seq: 1,
      status: 200,
      body: { state: { synthetic: true } },
    });
    expect(post).toHaveBeenCalledExactlyOnceWith(
      "journal",
      { action: "read" },
      expect.any(AbortSignal),
    );
    await expect(session.respond(request())).rejects.toThrow("Invalid Forms request");
    await expect(session.respond(request(2))).rejects.toThrow();
    expect(post).toHaveBeenCalledOnce();
  });

  it.each([
    { ...request(), token: "synthetic-token-not-for-the-worker" },
    request(1, "https://example.invalid/journal"),
    request(1, "journal", { action: "x".repeat(4096) }),
    request(2),
  ])("closes on an unexpected worker frame", async (frame) => {
    const post = vi.fn();
    const session = await send(post);
    session.launch("held", null);
    await expect(session.respond(frame)).rejects.toThrow("Invalid Forms request");
    await expect(session.respond(request())).rejects.toThrow();
    expect(post).not.toHaveBeenCalled();
  });

  it("returns only an export receipt and suppresses payloads on refusal", async () => {
    const file = "winesnap-journal-20261204-123000-" + "0".repeat(32) + ".json";
    const post = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ goal: {}, readings: [], version: 1 }))
      .mockResolvedValueOnce(Response.json({ file }))
      .mockResolvedValueOnce(Response.json({ private: "omitted" }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ complete: false, queued: true }, { status: 202 }));
    const session = await send(post);
    session.launch("owner", 24);
    await expect(session.respond(request(1, "export"))).resolves.toMatchObject({
      status: 503,
      body: null,
    });
    await expect(session.respond(request(2, "export"))).resolves.toMatchObject({
      status: 200,
      body: { file },
    });
    await expect(session.respond(request(3))).resolves.toMatchObject({ status: 403, body: null });
    await expect(
      session.respond(request(4, "account-erasure", { action: "delete_account" })),
    ).resolves.toMatchObject({ status: 202, body: { complete: false, queued: true } });
    session.close();
  });

  it("only accepts a bounded, non-final erasure status and keeps it distinct from submission", async () => {
    const queued = { complete: false, queued: true };
    const noReceipt = { complete: false, queued: false };
    const post = vi
      .fn()
      .mockResolvedValueOnce(Response.json(noReceipt))
      .mockResolvedValueOnce(Response.json(queued))
      .mockResolvedValueOnce(Response.json({ complete: true, queued: true }))
      .mockResolvedValueOnce(Response.json({ ...queued, user: "not a status field" }))
      .mockResolvedValueOnce(Response.json(queued, { status: 202 }))
      .mockResolvedValueOnce(Response.json(noReceipt, { status: 202 }));
    const session = await send(post);
    session.launch("held", null);
    const status = (seq) => request(seq, "account-erasure", { action: "check_delete_account" });
    await expect(session.respond(status(1))).resolves.toMatchObject({
      status: 200,
      body: noReceipt,
    });
    await expect(session.respond(status(2))).resolves.toMatchObject({ status: 200, body: queued });
    for (const seq of [3, 4, 5])
      await expect(session.respond(status(seq))).resolves.toMatchObject({
        status: 503,
        body: null,
      });
    const deletion = { action: "delete_account", confirm: "delete_account" };
    await expect(session.respond(request(6, "account-erasure", deletion))).resolves.toMatchObject({
      status: 503,
      body: null,
    });
    expect(post).toHaveBeenNthCalledWith(
      2,
      "account-erasure",
      status(2).body,
      expect.any(AbortSignal),
    );
  });

  it("suppresses late private replies on viewer exit or parent scope loss", async () => {
    for (const reason of ["exit", "owner"]) {
      const { promise, resolve } = Promise.withResolvers();
      const owner = new AbortController();
      const post = vi.fn(() => promise);
      const session = await send(post, owner.signal);
      session.launch("owner", null);
      const result = session.respond(request());
      const checked = expect(result).rejects.toThrow();
      if (reason === "exit") session.close();
      else owner.abort();
      expect(post.mock.calls[0][2].aborted).toBe(true);
      const response = Response.json({ state: "synthetic sensitive value" });
      resolve(response);
      await checked;
      expect(response.bodyUsed).toBe(true);
    }
  });

  it("does not accept an oversized successful response", async () => {
    const session = await send(async () => Response.json({ state: "x".repeat(262144) }));
    session.launch("owner", null);
    await expect(session.respond(request())).resolves.toMatchObject({ status: 503, body: null });
  });
});

describe("private Forms account scope", () => {
  const first = { user: { id: "owner" }, access_token: "synthetic-first-account-token" };
  const renewed = { ...first, access_token: "synthetic-renewed-account-token" };
  const peer = { user: { id: "peer" }, access_token: "synthetic-peer-account-token" };

  function watch(verify = vi.fn(async () => true)) {
    let change;
    const unsubscribe = vi.fn();
    const auth = {
      onAuthStateChange(callback) {
        change = callback;
        return { data: { subscription: { unsubscribe } } };
      },
    };
    return {
      watched: watchPrivateJournalFormsAccount({ auth, owner: "owner", verify }),
      emit: (event, session) => change(event, session),
      unsubscribe,
      verify,
    };
  }

  it("uses only the current verified owner token and closes when the account changes", async () => {
    const { watched, emit, verify, unsubscribe } = watch();
    const post = vi.fn(async () => Response.json({ state: { synthetic: true } }));
    await expect(watched.open(post)).resolves.toBeUndefined();
    emit("INITIAL_SESSION", first);
    const view = await watched.open(post);
    expect(verify).toHaveBeenCalledExactlyOnceWith(first.access_token);
    expect(view.session.launch("owner", 12)).not.toHaveProperty("token");
    emit("SIGNED_IN", first);
    expect(view.signal.aborted).toBe(false);
    await view.session.respond(request());
    expect(post).toHaveBeenCalledExactlyOnceWith(
      "journal",
      first.access_token,
      { action: "read" },
      expect.any(AbortSignal),
    );
    emit("SIGNED_IN", peer);
    expect(view.signal.aborted).toBe(true);
    await expect(view.session.respond(request(2))).rejects.toThrow();
    await expect(watched.open(post)).resolves.toBeUndefined();
    watched.close();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("ignores an old initial event after sign-out and closes on same-user session replacement", async () => {
    const { watched, emit } = watch();
    emit("SIGNED_IN", first);
    const active = await watched.open(vi.fn());
    emit("TOKEN_REFRESHED", renewed);
    expect(active.signal.aborted).toBe(true);
    const replacement = await watched.open(vi.fn());
    expect(replacement.signal.aborted).toBe(false);
    emit("SIGNED_OUT", null);
    expect(replacement.signal.aborted).toBe(true);
    emit("INITIAL_SESSION", first);
    await expect(watched.open(vi.fn())).resolves.toBeUndefined();
    watched.close();
  });

  it("refuses an admission completed after the owner has signed out", async () => {
    const decision = Promise.withResolvers();
    const { watched, emit } = watch(() => decision.promise);
    emit("INITIAL_SESSION", first);
    const pending = watched.open(vi.fn());
    emit("SIGNED_OUT", null);
    decision.resolve(true);
    await expect(pending).resolves.toBeUndefined();
    watched.close();
  });
});

describe("Forms stdout framing", () => {
  async function collect(parts) {
    const frames = [];
    for await (const frame of privateJournalFormsFrames(
      Readable.from(parts.map((part) => Buffer.from(part))),
    ))
      frames.push(frame);
    return frames;
  }

  it("decodes bounded split and coalesced line frames", async () => {
    await expect(collect(['{"seq"', ':1}\r\n{"seq":2}\n'])).resolves.toEqual([
      { seq: 1 },
      { seq: 2 },
    ]);
  });

  it.each([[" ".repeat(8193)], ['{"truncated":1}'], ["{}\n".repeat(65)]])(
    "rejects oversized or incomplete output",
    async (part) => expect(collect([part])).rejects.toThrow(),
  );
});
