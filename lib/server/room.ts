import type { Room, Song, Source } from "../model";
import { rpc, type DB, lock, ServiceError } from "./db";
import { evaluate, recommend } from "./groq";
import { search, playlist, verified } from "./youtube";
export const snapshot = (db: DB, actor: string, code: string) =>
  rpc<Room & { failures: number }>(db, "vr_snapshot", { actor, code });
export const command = <T = Record<string, unknown>>(
  db: DB,
  actor: string,
  code: string,
  op: string,
  payload: Record<string, unknown> = {},
) => rpc<T>(db, "vr_command", { actor, code, op, payload });
export async function record(
  db: DB,
  actor: string,
  room: Room,
  song: Song,
  source: Source,
  item?: string,
) {
  const verdict = await evaluate(db, song, room.settings, source);
  await command(db, actor, room.code, item ? "recheck" : "record", {
    ...verdict,
    version: room.version,
    song,
    source,
    item,
  });
  return verdict;
}
export async function recheck(db: DB, actor: string, room: Room) {
  const { data, error } = await db
    .from("queue_items")
    .select("id,song,source,song_moderation!inner(ai_reason)")
    .eq("room_id", room.id)
    .eq("status", "held")
    .eq(
      "song_moderation.ai_reason",
      "Room criteria changed. Awaiting a fresh evaluation.",
    )
    .limit(2);
  if (error) throw new ServiceError("Could not refresh song reviews.", 503);
  await Promise.all(
    (data || []).map(async (item) => {
      const song = await verified(db, item.song.videoId);
      await record(db, actor, room, song, item.source, item.id);
    }),
  );
  return { checked: data?.length || 0 };
}
const fallbackGroups: Record<string, string[]> = {
  Travel: ["Send Me On My Way Rusted Root", "Ilahi Arijit Singh"],
  Celebrations: ["Marry You Bruno Mars", "Celebration Kool & The Gang"],
  Lifestyle: ["Sunset Lover Petit Biscuit", "A Walk Tycho"],
  Festivals: ["Jai Ho AR Rahman", "Celebration Kool & The Gang"],
  "Social Gatherings": ["September Earth Wind Fire", "Levitating Dua Lipa"],
  "College Events": [
    "On Top of the World Imagine Dragons",
    "Feel So Close Calvin Harris",
  ],
};
import { occasions } from "../model";
function fallbackQueries(room: Room) {
  const s = room.settings,
    lang = s.languages.filter((l) => !l.startsWith("Mixed")).join(" ");
  const category =
    Object.entries(occasions).find(([, a]) => a.includes(s.occasion))?.[0] ||
    "Lifestyle";
  if (
    lang ||
    s.occasion === "Custom Occasion" ||
    [
      "Study Session",
      "Meditation",
      "Gym and Workout",
      "Onam",
      "Vishu",
      "Christmas",
      "Diwali",
      "Holi",
      "Eid Celebration",
    ].includes(s.occasion)
  )
    return [
      (
        lang +
        " " +
        (s.customOccasion || s.occasion) +
        " music official audio"
      ).trim(),
    ];
  return fallbackGroups[category] || fallbackGroups.Lifestyle;
}
export async function prepare(db: DB, actor: string, room: Room) {
  return lock(
    db,
    "dj:" + room.id,
    async () => {
      const existing = await db
        .from("queue_items")
        .select("video_id")
        .eq("room_id", room.id)
        .eq("status", "queued")
        .in("source", ["AI DJ", "Occasion Playlist"]);
      if ((existing.data?.length || 0) >= 2) return { prepared: 0 };
      const avoid = new Set([
        ...room.recent,
        ...room.queue.map((i) => i.song.videoId),
        ...(existing.data || []).map((x) => x.video_id),
        ...room.history
          .filter((i) => i.decision !== "approved")
          .map((i) => i.song.videoId),
      ]);
      let prepared = 0;
      async function add(songs: Song[], source: Source) {
        const song = songs.find((s) => !avoid.has(s.videoId));
        if (!song) return;
        avoid.add(song.videoId);
        const v = await record(db, actor, room, song, source);
        if (v.decision === "approved") prepared++;
      }
      if (room.settings.aiDj) {
        try {
          const suggestions = await recommend(db, room);
          for (const r of suggestions.slice(0, 2)) {
            const results = await search(db, r.search_query);
            const words =
              (r.title + " " + r.artist)
                .toLowerCase()
                .match(/[\p{L}\p{N}]+/gu) || [];
            await add(
              results.filter((s) => {
                const info = (s.title + " " + s.artist).toLowerCase();
                return (
                  words.filter((w) => info.includes(w)).length >=
                  Math.ceil(words.length * 0.65)
                );
              }),
              "AI DJ",
            );
          }
        } catch {
          /* Try the occasion playlist after an upstream error. */
        }
      }
      if (!prepared) {
        let playlistId = room.settings.playlist;
        if (!playlistId) {
          const { data } = await db
            .from("occasion_playlists")
            .select("playlist_id")
            .eq("occasion", room.settings.occasion)
            .in("language", room.settings.languages)
            .limit(1)
            .maybeSingle();
          playlistId = data?.playlist_id || "";
        }
        if (playlistId)
          await add(await playlist(db, playlistId), "Occasion Playlist");
        else
          for (const query of fallbackQueries(room)) {
            await add(await search(db, query), "Occasion Playlist");
            if (prepared) break;
          }
      }
      return { prepared };
    },
    90,
  );
}
