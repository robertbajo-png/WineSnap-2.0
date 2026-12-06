import { afterEach, describe, expect, it, vi } from "vitest";
import { approvedLocalBackend, ownedBackendOrigin } from "@/lib/backendScope";

const lstat = vi.hoisted(() => vi.fn());
vi.mock("node:fs/promises", async (original) => ({
  ...(await original<typeof import("node:fs/promises")>()),
  lstat,
}));

afterEach(() => {
  vi.unstubAllEnvs();
  lstat.mockReset();
});

describe("owned journal runtime notice gate", () => {
  it.each([
    ["sb_publishable_owned_configuration", "0123456789abcdef"],
    ["sb_publishable_runtime_check_not_a_real_key", undefined],
  ])("fails closed before reading runtime credentials", async (publicKey, fixtureRun) => {
    vi.resetModules();
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", publicKey);
    vi.stubEnv("WINESNAP_OWNED_DEV11_FIXTURE_RUN", fixtureRun);
    vi.stubEnv("WINESNAP_OWNED_DEV11_ENABLED", "true");
    vi.stubEnv("WINESNAP_OWNED_BACKEND_ENABLED", "true");
    vi.stubEnv("SUPABASE_URL", ownedBackendOrigin);
    expect(approvedLocalBackend(process.env)).toBe(ownedBackendOrigin);
    const { handleOwnedPrivateJournal } = await import("./runtime.server");
    const response = await handleOwnedPrivateJournal(
      new Request("http://127.0.0.1/api/dev11/journal", {
        method: "POST",
        headers: { "x-winesnap-dev11-proof": "a".repeat(64) },
        body: '{"action":"read"}',
      }),
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ error: "private_journal_unavailable" });
    expect(lstat).not.toHaveBeenCalled();
  });
});
