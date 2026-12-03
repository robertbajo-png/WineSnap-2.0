import { z } from "zod";
import { uuid } from "./domain";
import { createJournalHandler, journalUnavailable } from "./handler.server";
import { isJournalFixtureAccount, journalNoticeScope } from "./notice";
import type { WindowsJournalStore } from "./windows-store.server";

const identitySchema = z.object({
  id: uuid,
  email: z.string().optional(),
  app_metadata: z.record(z.string(), z.unknown()).optional(),
});
const loopback = /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/;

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

export function createWindowsJournalRuntime({
  enabled = false,
  fixtureBuildKey,
  fixtureRun,
  authOrigin,
  anonKey,
  proof,
  store,
}: {
  enabled?: boolean;
  fixtureBuildKey?: string;
  fixtureRun?: string;
  authOrigin: string;
  anonKey: string;
  proof: string;
  store: Pick<WindowsJournalStore, "command" | "confirm">;
}) {
  const scope = journalNoticeScope(fixtureBuildKey, fixtureRun);
  // The actual notice and delivery path are not approved. Ordinary builds cannot use this adapter.
  if (process.platform !== "win32" || !enabled || scope?.kind !== "fixture")
    return async () => journalUnavailable();
  if (
    !loopback.test(authOrigin) ||
    !new URL(authOrigin).port ||
    !/^[a-zA-Z0-9._-]{20,4096}$/.test(anonKey)
  )
    throw new Error("Native journal requires a pinned local identity endpoint");

  const run = scope.run;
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
  async function verify(token: string) {
    const parsed = identitySchema.safeParse(await get("/auth/v1/user", token));
    if (!parsed.success || !isJournalFixtureAccount(parsed.data, run)) return;
    if ((await get("/rest/v1/rpc/windows_journal_account_active", token)) === true)
      return parsed.data.id;
  }

  return createJournalHandler({
    proof,
    ownerForToken: verify,
    command: async (owner, input) => store.command(owner, input),
    confirm: async (owner, stamp, until, token) =>
      (await verify(token)) === owner && store.confirm(owner, stamp, until),
  });
}
