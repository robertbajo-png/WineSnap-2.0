import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ session: vi.fn(), user: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: mocks.session, getUser: mocks.user },
    functions: { invoke: mocks.invoke },
  },
}));
import { invokePrivacyAction } from "./privacyControls";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({
    data: { session: { access_token: "synthetic-owner-token" } },
    error: null,
  });
  mocks.user.mockResolvedValue({ data: { user: { id: "owner" } }, error: null });
  mocks.invoke.mockResolvedValue({ data: { complete: true }, error: null });
});
describe("account-bound privacy commands", () => {
  it("pins the verified token instead of relying on a possibly switched session", async () => {
    await invokePrivacyAction("delete_account", "owner");
    expect(mocks.user).toHaveBeenCalledWith("synthetic-owner-token");
    expect(mocks.invoke).toHaveBeenCalledWith("privacy-controls", {
      headers: { Authorization: "Bearer synthetic-owner-token" },
      body: { action: "delete_account", confirm: "delete_account" },
    });
  });
  it("aborts before mutation if the current token belongs to a different account", async () => {
    mocks.user.mockResolvedValue({ data: { user: { id: "stranger" } }, error: null });
    await expect(invokePrivacyAction("delete_account", "owner")).rejects.toThrow("Account changed");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("does not acknowledge missing or malformed completion responses", async () => {
    mocks.invoke.mockResolvedValue({ data: { queued: true }, error: null });
    await expect(invokePrivacyAction("delete_account", "owner")).rejects.toThrow(
      "Invalid privacy response",
    );
  });
  it("preserves the safe reauthentication signal but not arbitrary server details", async () => {
    mocks.invoke.mockResolvedValue({
      data: null,
      error: { context: Response.json({ error: "reauthentication_required" }, { status: 403 }) },
    });
    await expect(invokePrivacyAction("reset_memory", "owner")).rejects.toThrow(
      "reauthentication_required",
    );
    mocks.invoke.mockResolvedValue({
      data: null,
      error: { context: Response.json({ error: "private provider details" }, { status: 500 }) },
    });
    await expect(invokePrivacyAction("reset_memory", "owner")).rejects.toThrow(
      "Privacy request failed",
    );
  });
  function nativeBrowser(response: Response, origin = "http://127.0.0.1:5212") {
    vi.stubEnv("VITE_OWNED_BACKEND_ENABLED", "true");
    vi.stubEnv("VITE_OWNED_NATIVE_ERASURE_ENABLED", "true");
    vi.stubGlobal("window", { location: { origin } });
    const fetch = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }
  it("routes the ordinary deletion button to the private Windows boundary with the pinned token", async () => {
    const fetch = nativeBrowser(Response.json({ complete: false, queued: true }, { status: 202 }));
    await expect(invokePrivacyAction("delete_account", "owner")).resolves.toEqual({
      complete: false,
      queued: true,
    });
    expect(fetch).toHaveBeenCalledWith(
      "http://127.0.0.1:5218/api/dev11/account-erasure",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer synthetic-owner-token",
        },
        body: '{"action":"delete_account","confirm":"delete_account"}',
        credentials: "omit",
      }),
    );
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it("only sends an unbound account to ordinary deletion after an explicit Windows response", async () => {
    nativeBrowser(new Response(null, { status: 204 }));
    await expect(invokePrivacyAction("delete_account", "owner")).resolves.toEqual({
      complete: true,
    });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
  it.each([401, 403, 404, 503])(
    "never falls back after a private Windows denial (%s)",
    async (status) => {
      nativeBrowser(new Response(null, { status }));
      await expect(invokePrivacyAction("delete_account", "owner")).rejects.toThrow(
        "Privacy request failed",
      );
      expect(mocks.invoke).not.toHaveBeenCalled();
    },
  );
  it("does not contact the Windows boundary from another origin", async () => {
    const fetch = nativeBrowser(new Response(null, { status: 204 }), "https://example.invalid");
    await expect(invokePrivacyAction("delete_account", "owner")).rejects.toThrow(
      "Privacy request failed",
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
