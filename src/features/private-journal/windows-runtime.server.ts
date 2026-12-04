import { z } from "zod";
import { recentSignIn } from "../../../supabase/functions/_shared/privacy";
import { uuid } from "./domain";
import {
  createJournalHandler,
  journalBearer,
  journalProofCheck,
  journalResponseHeaders,
  journalUnavailable,
  readJournalJson,
} from "./handler.server";
import { isJournalFixtureAccount, journalNoticeScope } from "./notice";
import type { createWindowsJournalErasure } from "./windows-erasure.server";
import type { WindowsJournalStore } from "./windows-store.server";

const identitySchema = z.object({
  id: uuid,
  email: z.string().optional(),
  last_sign_in_at: z.string().nullish(),
  app_metadata: z.record(z.string(), z.unknown()).optional(),
});
const loopback = /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/;
const accessStatus = z.enum(["active", "erasing", "unbound", "unavailable"]);
const erasureCommand = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("delete_account"), confirm: z.literal("delete_account") }),
  z.strictObject({ action: z.literal("check_delete_account") }),
]);

async function boundedIdentityReply(response: Response) {
  if (
    !response.ok ||
    response.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    !response.body
  ) {
    await response.body?.cancel();
    return undefined;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done)
        return JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, bytes)),
        ) as unknown;
      bytes += value.length;
      if (bytes > 16_384) return undefined;
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

type IdentityConfig = {
  enabled?: boolean;
  fixtureBuildKey?: string;
  fixtureRun?: string;
  authOrigin: string;
  anonKey: string;
  installation: string;
};

function fixtureIdentity({
  enabled = false,
  fixtureBuildKey,
  fixtureRun,
  authOrigin,
  anonKey,
  installation,
}: IdentityConfig) {
  const scope = journalNoticeScope(fixtureBuildKey, fixtureRun);
  // The actual notice and delivery path are not approved. Ordinary builds cannot use this adapter.
  if (process.platform !== "win32" || !enabled || scope?.kind !== "fixture") return;
  if (
    !loopback.test(authOrigin) ||
    !new URL(authOrigin).port ||
    !/^[a-zA-Z0-9._-]{20,4096}$/.test(anonKey)
  )
    throw new Error("Native journal requires a pinned local identity endpoint");

  const run = scope.run;
  const accessPath =
    "/rest/v1/rpc/windows_journal_session_access?" +
    new URLSearchParams({ _installation: uuid.parse(installation) });
  async function get(path: string, token: string) {
    const response = await fetch(authOrigin + path, {
      method: "GET",
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    return boundedIdentityReply(response);
  }
  async function user(token: string) {
    const parsed = identitySchema.safeParse(await get("/auth/v1/user", token));
    if (parsed.success && isJournalFixtureAccount(parsed.data, run)) return parsed.data;
  }
  return {
    user,
    access: async (token: string) => accessStatus.safeParse(await get(accessPath, token)).data,
  };
}

function fixtureOwner({ owner, ...options }: IdentityConfig & { owner: string }) {
  const identity = fixtureIdentity(options);
  if (!identity) return;
  uuid.parse(owner);
  return async (token: string, expected: "active" | "erasing" = "active") => {
    const user = await identity.user(token);
    if (user?.id !== owner) return;
    if (expected === "erasing" && !recentSignIn(user.last_sign_in_at ?? undefined)) return;
    if ((await identity.access(token)) === expected) return user.id;
  };
}

export function createWindowsJournalViewerBinding(options: IdentityConfig & { owner: string }) {
  const verify = fixtureOwner(options);
  return async (token: string, mode: "journal" | "erasure-status" = "journal") => {
    try {
      if (!verify || (mode !== "journal" && mode !== "erasure-status")) return false;
      return (await verify(token, mode === "journal" ? "active" : "erasing")) === options.owner;
    } catch {
      return false;
    }
  };
}

export function createWindowsJournalRuntime({
  proof,
  store,
  ...options
}: IdentityConfig & {
  proof: string;
  owner: string;
  store: Pick<WindowsJournalStore, "command" | "confirm">;
}) {
  const verify = fixtureOwner(options);
  if (!verify) return async () => journalUnavailable();
  return createJournalHandler({
    proof,
    ownerForToken: verify,
    command: async (owner, input) => store.command(owner, input),
    confirm: async (owner, stamp, until, token) =>
      (await verify(token)) === owner && store.confirm(owner, stamp, until),
  });
}

export function createWindowsAccountErasureHandler({
  proof,
  owner,
  erasure,
  ...options
}: IdentityConfig & {
  proof: string;
  owner: string;
  erasure: Pick<ReturnType<typeof createWindowsJournalErasure>, "request" | "retry">;
}) {
  const identity = fixtureIdentity(options);
  if (!identity) return async () => journalUnavailable();
  uuid.parse(owner);
  const checkProof = journalProofCheck(proof);
  return async (request: Request) => {
    const url = new URL(request.url);
    if (!checkProof(request) || url.pathname !== "/api/dev11/account-erasure" || url.search)
      return journalUnavailable();
    if (request.method !== "POST") return journalUnavailable(405);
    const token = journalBearer(request);
    if (!token) return journalUnavailable(401);
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
      return journalUnavailable(415);
    try {
      const input = erasureCommand.safeParse(await readJournalJson(request));
      if (!input.success) return journalUnavailable(400);
      const checking = input.data.action === "check_delete_account";
      const user = await identity.user(token);
      if (!user || (checking && user.id !== owner)) return journalUnavailable(401);
      if (!recentSignIn(user.last_sign_in_at ?? undefined))
        return Response.json(
          { error: "reauthentication_required" },
          { status: 403, headers: journalResponseHeaders },
        );
      request.signal.throwIfAborted();
      const disposition = await identity.access(token);
      request.signal.throwIfAborted();
      if (disposition === "unbound" && user.id !== owner)
        return new Response(null, { status: 204, headers: journalResponseHeaders });
      if (user.id !== owner || (disposition !== "active" && disposition !== "erasing"))
        return journalUnavailable(503);
      if (checking) {
        // The signed session's disposition reflects the durable SQL receipt, not local purge completion.
        return Response.json(
          { complete: false, queued: disposition === "erasing" },
          { headers: journalResponseHeaders },
        );
      }
      const result =
        disposition === "erasing" ? await erasure.retry() : await erasure.request(user.id);
      // Only a durable ordinary receipt can be acknowledged as queued to the caller.
      return result.queued
        ? Response.json(
            { complete: false, queued: true },
            { status: 202, headers: journalResponseHeaders },
          )
        : journalUnavailable(503);
    } catch {
      return journalUnavailable(503);
    }
  };
}
