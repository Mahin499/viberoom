import { createClient, type SupabaseClient } from "@supabase/supabase-js";
let instance: SupabaseClient | undefined;
export function supabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key)
    throw new Error(
      "Live rooms need Supabase configuration. You can explore the demo now.",
    );
  return (instance ??= createClient(url, key));
}
let signingIn: Promise<string> | undefined;
async function signIn() {
  const client = supabase();
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error("Could not restore your session. Please retry.");
  if (data.session) return data.session.access_token;
  const res = await client.auth.signInAnonymously();
  if (res.error || !res.data.session)
    throw new Error(
      "Could not sign in. Check the connection and anonymous authentication settings.",
    );
  return res.data.session.access_token;
}
async function token() {
  signingIn ??= signIn().finally(() => {
    signingIn = undefined;
  });
  return signingIn;
}
export async function api<T>(
  route: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const res = await fetch("/api/" + route, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + (await token()),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await res
    .json()
    .catch(() => ({ error: "The room service could not be reached." }));
  if (!res.ok) throw new Error(data.error || "Please try again.");
  return data as T;
}
