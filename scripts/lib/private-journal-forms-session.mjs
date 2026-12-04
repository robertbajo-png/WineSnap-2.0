import {
  privateJournalExportName,
  privateJournalReplyLimit,
} from "./owned-private-journal-export.mjs";

const paths = new Set(["journal", "export", "account-erasure"]);
const steps = new Set(["owner", "without_estimate", "held", "parent_exit"]);
const emptyStatuses = new Set([204, 400, 401, 403, 404, 409, 429, 503]);
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

async function readViewerBody(response, signal) {
  if (response.headers.get("content-type")?.split(";")[0] !== "application/json" || !response.body)
    throw new Error("Missing Forms journal reply");
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done)
        return JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, bytes)),
        );
      bytes += value.length;
      if (bytes > privateJournalReplyLimit) throw new Error("Forms journal reply too large");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Only the parent can supply an authenticated transport. The worker sends no identity.
export async function createPrivateJournalFormsSession({ authorize, post, signal }) {
  if (signal?.aborted || (await authorize()) !== true || signal?.aborted) return;
  const lifetime = new AbortController();
  const scope = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
  let launched = false;
  let busy = false;
  let next = 1;
  return {
    close: () => lifetime.abort(),
    launch(step, portionEstimate) {
      scope.throwIfAborted();
      if (
        launched ||
        !steps.has(step) ||
        !(portionEstimate === null || (Number.isFinite(portionEstimate) && portionEstimate >= 0))
      )
        throw new Error("Invalid Forms launch");
      launched = true;
      return {
        kind: "launch",
        protocol: "winesnap-native-forms-fixture-v3",
        step,
        portionEstimate,
      };
    },
    async respond(frame) {
      scope.throwIfAborted();
      if (
        !launched ||
        busy ||
        !isRecord(frame) ||
        Object.keys(frame).length !== 4 ||
        frame.kind !== "request" ||
        frame.seq !== next ||
        !paths.has(frame.path) ||
        !isRecord(frame.body) ||
        Buffer.byteLength(JSON.stringify(frame.body), "utf8") > 4096
      ) {
        lifetime.abort();
        throw new Error("Invalid Forms request");
      }
      const { path, seq, body } = frame;
      next++;
      busy = true;
      const requestSignal = AbortSignal.any([
        scope,
        AbortSignal.timeout(path === "export" ? 42_000 : 22_000),
      ]);
      const reply = (status, body = null) => ({ kind: "reply", seq, status, body });
      try {
        const response = await post(path, body, requestSignal);
        if (requestSignal.aborted) {
          await response.body?.cancel();
          requestSignal.throwIfAborted();
        }
        const status = response.status;
        if (status !== (path === "account-erasure" ? 202 : 200)) {
          await response.body?.cancel();
          requestSignal.throwIfAborted();
          return reply(emptyStatuses.has(status) ? status : 503);
        }
        const value = await readViewerBody(response, requestSignal);
        requestSignal.throwIfAborted();
        if (
          !isRecord(value) ||
          (path === "export" &&
            (Object.keys(value).length !== 1 ||
              typeof value.file !== "string" ||
              !privateJournalExportName.test(value.file))) ||
          (path === "account-erasure" &&
            (Object.keys(value).length !== 2 || value.complete !== false || value.queued !== true))
        )
          return reply(503);
        return reply(status, value);
      } catch {
        scope.throwIfAborted();
        return reply(503);
      } finally {
        busy = false;
      }
    },
  };
}

export async function* privateJournalFormsFrames(stdout) {
  let pending = Buffer.alloc(0);
  let count = 0;
  for await (const chunk of stdout) {
    const bytes = Buffer.concat([pending, chunk]);
    let start = 0;
    for (let end = bytes.indexOf(10); end >= 0; end = bytes.indexOf(10, start)) {
      if (++count > 64 || end - start > 8192) throw new Error("Invalid Forms message size");
      yield JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(start, end)),
      );
      start = end + 1;
    }
    pending = bytes.subarray(start);
    if (pending.length > 8192) throw new Error("Incomplete Forms message too large");
  }
  if (pending.length) throw new Error("Incomplete Forms message");
}
