import { supabase } from "@/integrations/supabase/client";
import {
  privateJournalEndpoint,
  privateJournalPageOrigin,
} from "@/features/private-journal/feature";

const denied = (status: number) => ({
  data: null,
  error: { context: new Response(null, { status }) },
});

async function nativeErasure(body: Record<string, unknown>, token?: string) {
  if (
    import.meta.env.VITE_OWNED_BACKEND_ENABLED !== "true" ||
    typeof window === "undefined" ||
    window.location.origin !== privateJournalPageOrigin
  )
    return denied(404);
  if (!token) return denied(401);
  try {
    const response = await fetch(privateJournalEndpoint + "/api/dev11/account-erasure", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(22_000),
    });
    // Only the authenticated Windows verdict for an unbound account allows the ordinary path.
    if (response.status === 204) return null;
    if (response.status !== 202) return { data: null, error: { context: response } };
    const queued = await response.json();
    if (queued?.complete !== false || queued?.queued !== true) return denied(503);
    return { data: { complete: false as const, queued: true as const }, error: null };
  } catch {
    return denied(503);
  }
}

export async function invokePrivacy(
  name: "privacy-controls" | "privacy-export",
  body: Record<string, unknown> = {},
  token?: string,
) {
  if (
    import.meta.env.VITE_OWNED_NATIVE_ERASURE_ENABLED === "true" &&
    name === "privacy-controls" &&
    body.action === "delete_account"
  ) {
    const result = await nativeErasure(body, token);
    if (result) return result;
  }
  if (import.meta.env.VITE_LOCAL_AI_ENABLED !== "true")
    return supabase.functions.invoke(name, {
      body,
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    });
  const session = token ? null : await supabase.auth.getSession();
  const jwt = token ?? session?.data.session?.access_token;
  if (!jwt) return { data: null, error: { context: new Response(null, { status: 401 }) } };
  try {
    const response = await fetch(`/api/privacy/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
      body: JSON.stringify(body),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) return { data: null, error: { context: response } };
    return { data: await response.json(), error: null };
  } catch {
    return { data: null, error: { context: new Response(null, { status: 503 }) } };
  }
}
