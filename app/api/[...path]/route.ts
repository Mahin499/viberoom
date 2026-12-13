import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { settingsSchema } from "@/lib/model";
import { database, rpc, lock, ServiceError } from "@/lib/server/db";
import { command, prepare, recheck, record, snapshot } from "@/lib/server/room";
import { search, verified } from "@/lib/server/youtube";
import { assist } from "@/lib/server/groq";
export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";
const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6}$/, "Enter a six-character room code.");
const querySchema = z
  .string()
  .trim()
  .min(2, "Enter at least two characters.")
  .max(150);
const uuid = z.uuid(),
  video = z.string().regex(/^[\w-]{11}$/);
const actions: Record<string, string> = {
  "rooms/join": "join",
  "rooms/leave": "leave",
  "rooms/heartbeat": "heartbeat",
  "rooms/close": "close",
  "music/remove": "remove",
  "votes/song": "vote",
  "votes/skip": "skip",
  "moderation/approve": "approve",
  "moderation/reject": "reject",
  "playback/start": "start",
  "playback/next": "next",
  "playback/admin-skip": "admin-skip",
  "playback/ended": "ended",
  "playback/error": "error",
  "playback/sync": "sync",
  "playback/lease": "lease",
  "playback/release": "release",
};
type Context = { params: Promise<{ path: string[] }> };
async function handle(req: NextRequest, context: Context) {
  try {
    const segments = (await context.params).path,
      route = segments.join("/");
    const token = req.headers
      .get("authorization")
      ?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) throw new ServiceError("Sign in to your room.", 401);
    const db = database(),
      { data, error } = await db.auth.getUser(token);
    if (error || !data.user)
      throw new ServiceError("Your session expired. Rejoin the room.", 401);
    const actor = data.user.id;
    const read = req.method === "GET";
    const roomRead =
      read &&
      segments.length === 2 &&
      segments[0] === "rooms" &&
      /^[a-z0-9]{6}$/i.test(segments[1]);
    if (
      (read &&
        !roomRead &&
        !["music/search", "moderation/pending", "moderation/history"].includes(
          route,
        )) ||
      (!read &&
        ["music/search", "moderation/pending", "moderation/history"].includes(
          route,
        ))
    )
      throw new ServiceError("Unsupported request method.", 405);
    let input: Record<string, unknown> = {};
    if (read) input = Object.fromEntries(req.nextUrl.searchParams);
    else {
      if (!req.headers.get("content-type")?.startsWith("application/json"))
        throw new ServiceError("Use a JSON request.", 415);
      const raw = await req.text();
      if (raw.length > 12000)
        throw new ServiceError("Request is too large.", 413);
      try {
        input = z.record(z.string(), z.unknown()).parse(JSON.parse(raw));
      } catch {
        throw new ServiceError("Invalid JSON request.");
      }
    }
    const expensive = [
      "music/search",
      "music/add",
      "ai/validate-song",
      "ai/recommend",
      "ai/search-assist",
      "rooms/recheck",
    ].includes(route);
    const limit =
      route === "rooms/create"
        ? 6
        : expensive
          ? 20
          : route === "rooms/join"
            ? 25
            : 240;
    const key =
      actor + ":" + (roomRead ? "snapshot" : expensive ? "providers" : route);
    if (!(await rpc(db, "vr_limit", { k: key, maximum: limit, seconds: 60 })))
      throw new ServiceError("Too many requests. Try again in a minute.", 429);
    const ok = (value: unknown) =>
      NextResponse.json(value, {
        headers: { "Cache-Control": "private, no-store" },
      });
    if (route === "rooms/create") {
      const config = settingsSchema.parse(input.settings);
      const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      for (let i = 0; i < 5; i++) {
        const code = Array.from(
          { length: 6 },
          () => letters[randomInt(letters.length)],
        ).join("");
        try {
          await rpc(db, "vr_create", { actor, code, config });
          return ok({ code });
        } catch (e) {
          if (!(e instanceof ServiceError) || e.status !== 409) throw e;
        }
      }
      throw new ServiceError(
        "Could not allocate a room code. Please retry.",
        503,
      );
    }
    const code = codeSchema.parse(roomRead ? segments[1] : input.code);
    if (roomRead) return ok(await snapshot(db, actor, code));
    if (actions[route]) {
      const op = actions[route];
      const p: Record<string, unknown> = {};
      if (["remove", "vote", "approve", "reject"].includes(op))
        p.id = uuid.parse(input.id);
      if (route.startsWith("playback/"))
        p.controller = uuid.parse(input.controller);
      if (
        [
          "skip",
          "start",
          "next",
          "admin-skip",
          "ended",
          "error",
          "sync",
        ].includes(op)
      )
        p.expected = uuid.nullable().parse(input.expected);
      if (op === "sync") {
        p.position = z.number().min(0).max(604800).parse(input.position);
        p.playing = z.boolean().parse(input.playing);
      }
      return ok(await command(db, actor, code, op, p));
    }
    const room = await snapshot(db, actor, code);
    if (room.status === "closed")
      throw new ServiceError("This room has ended.", 410);
    if (route === "music/search")
      return ok(await search(db, querySchema.parse(input.q)));
    if (route === "ai/search-assist")
      return ok(await assist(db, querySchema.parse(input.q)));
    if (["ai/validate-song", "music/add"].includes(route)) {
      const id = video.parse(input.videoId);
      return ok(
        await lock(
          db,
          "request:" + room.id + ":" + id,
          async () => {
            if (
              room.current?.song.videoId === id ||
              room.queue.some((i) => i.song.videoId === id)
            )
              throw new ServiceError(
                "This song is already playing or queued.",
                409,
              );
            const pending = await db
              .from("song_moderation")
              .select("id")
              .eq("room_id", room.id)
              .eq("video_id", id)
              .eq("final_decision", "review_required")
              .limit(1)
              .maybeSingle();
            if (pending.data)
              throw new ServiceError(
                "This song is already awaiting host approval.",
                409,
              );
            const song = await verified(db, id);
            return record(
              db,
              actor,
              room,
              song,
              room.role === "host" ? "Host Music" : "Guest Queue",
            );
          },
          30,
        ),
      );
    }
    if (room.role !== "host")
      throw new ServiceError("Host permission required.", 403);
    if (route === "rooms/settings" || route === "moderation/settings")
      return ok(
        await command(db, actor, code, "settings", {
          settings: settingsSchema.parse(input.settings),
          version: z.number().int().positive().parse(input.version),
        }),
      );
    if (route === "ai/recommend") return ok(await prepare(db, actor, room));
    if (route === "rooms/recheck") return ok(await recheck(db, actor, room));
    if (route === "moderation/history" || route === "moderation/pending")
      return ok(
        room.history.filter(
          (m) => route.endsWith("history") || m.decision === "review_required",
        ),
      );
    throw new ServiceError("Unknown room action.", 404);
  } catch (error) {
    const status =
      error instanceof ServiceError
        ? error.status
        : error instanceof z.ZodError
          ? 400
          : 503;
    return NextResponse.json(
      {
        error:
          error instanceof ServiceError
            ? error.message
            : error instanceof z.ZodError
              ? error.issues[0]?.message || "Invalid request."
              : "The service is temporarily unavailable. Please retry.",
      },
      { status },
    );
  }
}
export { handle as GET, handle as POST };
