import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import type { Room, Song } from "../lib/model";
import { defaults } from "../lib/model";
export async function databaseFixture() {
  const db = new PGlite();
  await db.exec(
    "create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;create publication supabase_realtime;",
  );
  await db.exec(
    await readFile(
      new URL("../supabase/migrations/001_viberoom.sql", import.meta.url),
      "utf8",
    ),
  );
  // PGlite supplies PostgreSQL but not Supabase's Realtime schema or pg_cron.
  await db.exec(
    "create schema realtime;create table realtime.messages(extension text);alter table realtime.messages enable row level security;create function realtime.topic() returns text language sql as $$ select ''::text $$;",
  );
  const upkeep = await readFile(
    new URL(
      "../supabase/migrations/002_presence_and_retention.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await db.exec(upkeep.split("create extension if not exists pg_cron;")[0]);
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/003_ai_dj_buffer_and_history.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  const host = randomUUID(),
    guests = [randomUUID(), randomUUID(), randomUUID()],
    code = "MUSIC7";
  for (const id of [host, ...guests])
    await db.query("insert into auth.users values($1)", [id]);
  const rpc = async <T>(name: string, args: unknown[]) => {
    const result = await db.query<{ v: T }>(
      "select " +
        name +
        "(" +
        args.map((_, i) => "$" + (i + 1)).join(",") +
        ") v",
      args,
    );
    return result.rows[0].v;
  };
  const cmd = (
    actor: string,
    action: string,
    payload: Record<string, unknown> = {},
  ) => rpc("vr_command", [actor, code, action, JSON.stringify(payload)]);
  const snapshot = (actor = host) => rpc<Room>("vr_snapshot", [actor, code]);
  const settings = { ...defaults, hostName: "Host", skipThreshold: 2 };
  await rpc("vr_create", [host, code, JSON.stringify(settings)]);
  for (const actor of guests) await cmd(actor, "join");
  const song = (n: number): Song => ({
    videoId: "testvideo" + String(n).padStart(2, "0"),
    title: "Track " + n,
    artist: "Test ensemble",
    art: "/art/social.jpg",
    duration: 60,
  });
  const add = (
    n: number,
    decision = "approved",
    source = "Guest Queue",
    actor = guests[0],
    version = 1,
  ) =>
    cmd(actor, "record", {
      song: song(n),
      decision,
      reason: "Test fixture",
      version,
      source,
    });
  return { db, host, guests, code, rpc, cmd, snapshot, settings, song, add };
}
