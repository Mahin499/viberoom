import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";
export class ServiceError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function database() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new ServiceError(
      "Live rooms need Supabase configuration. Explore the demo to try VibeRoom.",
      503,
    );
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export type DB = ReturnType<typeof database>;
export async function rpc<T>(
  db: DB,
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  let { data, error } = await db.rpc(name, args);
  if (
    error &&
    !error.code &&
    /fetch failed|socket|econnreset|network/i.test(error.message)
  ) {
    await new Promise((r) => setTimeout(r, 40));
    ({ data, error } = await db.rpc(name, args));
  }
  if (error) {
    if (error.code === "23505")
      throw new ServiceError("This item already exists.", 409);
    if (error.code === "P0001")
      throw new ServiceError(
        error.message,
        /permission|controlled|Join this/.test(error.message) ? 403 : 409,
      );
    console.error("[VibeRoom DB RPC]", name, error.code, error.message);
    throw new ServiceError(
      "The room database is unavailable. Check the connection and migrations.",
      503,
    );
  }
  return data as T;
}
export const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const inHours = (n: number) =>
  new Date(Date.now() + n * 3600000).toISOString();
export async function lock<T>(
  db: DB,
  key: string,
  run: () => Promise<T>,
  seconds = 40,
) {
  const token = randomUUID();
  if (!(await rpc(db, "vr_lock", { k: key, owner_token: token, seconds })))
    throw new ServiceError(
      "This request is already in progress. Try again shortly.",
      409,
    );
  try {
    return await run();
  } finally {
    await db.from("work_locks").delete().eq("id", key).eq("token", token);
  }
}
export async function cached<T>(
  db: DB,
  key: string,
  run: () => Promise<T>,
  hours = 6,
): Promise<T> {
  const { data } = await db
    .from("search_cache")
    .select("search_results")
    .eq("id", key)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (data) return data.search_results as T;
  return lock(db, key, async () => {
    const result = await run();
    await db
      .from("search_cache")
      .upsert({
        id: key,
        search_results: result,
        created_at: new Date().toISOString(),
        expires_at: inHours(hours),
      });
    return result;
  });
}
