import {
  canonicalTitle,
  isDuplicateSong,
  type Room,
  type Song,
  type Source,
} from "../model";
import {
  playlistCatalog,
  prioritizePlaylists,
  type PlaylistMeta,
} from "../playlists";
import { inHours, rpc, type DB, lock, ServiceError } from "./db";
import {
  evaluate,
  identifyCanonical,
  occasionRecommendations,
  recommend,
} from "./groq";
import {
  search,
  playlist,
  resolvePlaylist,
  verified,
  type ResolvedPlaylist,
} from "./youtube";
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
  Travel: [
    "Send Me On My Way Rusted Root",
    "Ilahi Arijit Singh",
    "Life is a Highway Rascal Flatts",
    "Safarnama Tamasha",
  ],
  Celebrations: [
    "Marry You Bruno Mars",
    "Celebration Kool & The Gang",
    "Gallan Goodiyaan Dil Dhadakne Do",
    "Can't Stop the Feeling Justin Timberlake",
  ],
  Lifestyle: [
    "Sunset Lover Petit Biscuit",
    "A Walk Tycho",
    "Weightless Marconi Union",
    "Cold Little Heart Michael Kiwanuka",
  ],
  Festivals: [
    "Jai Ho AR Rahman",
    "Celebration Kool & The Gang",
    "Balam Pichkari Pritam",
    "Onam Festival Songs Malayalam",
  ],
  "Social Gatherings": [
    "September Earth Wind Fire",
    "Levitating Dua Lipa",
    "Uptown Funk Bruno Mars",
    "Blinding Lights The Weeknd",
  ],
  "College Events": [
    "On Top of the World Imagine Dragons",
    "Feel So Close Calvin Harris",
    "Don't You Worry Child Swedish House Mafia",
    "Badtameez Dil Pritam",
  ],
};
import { occasions } from "../model";
function fallbackQueries(room: Room) {
  const s = room.settings,
    lang = s.languages.filter((l) => !l.startsWith("Mixed")).join(" ");
  const category =
    Object.entries(occasions).find(([, a]) => a.includes(s.occasion))?.[0] ||
    "Lifestyle";
  const label = (lang + " " + (s.customOccasion || s.occasion)).trim();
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
      label + " music official audio",
      label + " hit songs official",
      label + " playlist tracks",
    ];
  return fallbackGroups[category] || fallbackGroups.Lifestyle;
}
export async function prepare(db: DB, actor: string, room: Room) {
  return lock(
    db,
    "dj:" + room.id,
    async () => {
      const existing = await db
        .from("ai_fallback_buffer")
        .select("video_id,song")
        .eq("room_id", room.id)
        .eq("settings_version", room.version)
        .eq("status", "ready");
      const existingRows = (existing.data || []) as {
        video_id: string;
        song?: Song;
      }[];
      const readyCount =
        existingRows.length + (room.preparedNext ? 1 : 0);
      if (readyCount >= 5) return { prepared: 0, exhausted: false };

      const target = 5 - readyCount;
      const avoidIds = new Set<string>([
        ...(room.current ? [room.current.song.videoId] : []),
        ...(room.preparedNext ? [room.preparedNext.song.videoId] : []),
        ...room.recent,
        ...room.queue.map((i) => i.song.videoId),
        ...existingRows.map((x) => x.video_id),
        ...room.history
          .filter((i) => i.decision !== "approved")
          .map((i) => i.song.videoId),
      ]);
      const avoidSongs: { videoId?: string; title: string; artist?: string }[] =
        [
          ...(room.current
            ? [
                {
                  videoId: room.current.song.videoId,
                  title: room.current.song.title,
                  artist: room.current.song.artist,
                },
              ]
            : []),
          ...(room.preparedNext
            ? [
                {
                  videoId: room.preparedNext.song.videoId,
                  title: room.preparedNext.song.title,
                  artist: room.preparedNext.song.artist,
                },
              ]
            : []),
          ...room.queue.map((q) => ({
            videoId: q.song.videoId,
            title: q.song.title,
            artist: q.song.artist,
          })),
          ...(room.playedHistory || []).map((h) => ({
            videoId: h.videoId,
            title: h.title,
            artist: h.artist,
          })),
          ...existingRows.map((row) => ({
            videoId: row.video_id,
            title: row.song?.title || "",
            artist: row.song?.artist || "",
          })),
          ...room.history
            .filter((i) => i.decision !== "approved")
            .map((r) => ({
              videoId: r.song.videoId,
              title: r.song.title,
              artist: r.song.artist,
            })),
        ].filter((s) => !!s.title);

      const isExcluded = async (song: Song) => {
        if (avoidIds.has(song.videoId)) return true;
        if (avoidSongs.some((a) => isDuplicateSong(song, a))) return true;
        const ambiguous =
          /[|/\\]|\b(cover|mashup|lyrics?|live at|unplugged|reverb|slowed)\b/i.test(
            song.title,
          ) || !song.artist;
        if (ambiguous) {
          const canon = await identifyCanonical(db, song);
          if (
            avoidSongs.some((a) =>
              isDuplicateSong(
                {
                  videoId: song.videoId,
                  title: canon.original_title,
                  artist: canon.original_artist,
                },
                a,
              ),
            )
          )
            return true;
        }
        return false;
      };

      const items: {
        song: Song;
        source: Source;
        reason: string;
        canonicalKey: string;
      }[] = [];
      async function accept(songs: Song[], source: Source, reason = "") {
        for (const song of songs) {
          if (items.length >= target) break;
          if (await isExcluded(song)) continue;
          avoidIds.add(song.videoId);
          avoidSongs.push({
            videoId: song.videoId,
            title: song.title,
            artist: song.artist,
          });
          const v = await evaluate(db, song, room.settings, source);
          if (v.decision === "approved") {
            items.push({
              song,
              source,
              reason: reason || v.reason,
              canonicalKey: canonicalTitle(song.title, song.artist),
            });
            return true;
          }
        }
        return false;
      }

      if (room.settings.aiDj) {
        for (const varietyHint of [false, true]) {
          if (items.length > 0 || (varietyHint && items.length >= target))
            break;
          try {
            const suggestions = await recommend(
              db,
              room,
              avoidSongs,
              varietyHint,
            );
            for (const r of suggestions) {
              if (items.length >= target) break;
              if (
                avoidSongs.some((a) =>
                  isDuplicateSong({ title: r.title, artist: r.artist }, a),
                )
              )
                continue;
              const results = await search(db, r.search_query);
              const words =
                (r.title + " " + r.artist)
                  .toLowerCase()
                  .match(/[\p{L}\p{N}]+/gu) || [];
              await accept(
                results.filter((s) => {
                  const info = (s.title + " " + s.artist).toLowerCase();
                  return (
                    words.filter((w) => info.includes(w)).length >=
                    Math.ceil(words.length * 0.65)
                  );
                }),
                "AI DJ",
                "Curated for " +
                  (room.settings.customOccasion || room.settings.occasion),
              );
            }
          } catch {
            break;
          }
        }
      }

      if (items.length < target) {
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
        if (playlistId) {
          const plSongs = await playlist(db, playlistId);
          while (items.length < target) {
            const added = await accept(plSongs, "Occasion Playlist");
            if (!added) break;
          }
        }
        if (items.length < target) {
          for (const query of fallbackQueries(room)) {
            if (items.length >= target) break;
            try {
              const songs = await search(db, query);
              while (items.length < target) {
                const added = await accept(songs, "Occasion Playlist");
                if (!added) break;
              }
            } catch {
              /* Continue through fallback queries. */
            }
          }
        }
      }

      if (items.length > 0) {
        await command(db, actor, room.code, "buffer", {
          version: room.version,
          items,
        });
      }
      return {
        prepared: items.length,
        exhausted: items.length === 0 && readyCount === 0,
      };
    },
    90,
  );
}

export type RecommendedSong = Song & {
  mood?: string;
  reason?: string;
  aiRecommended: boolean;
};

export type OccasionFeed = {
  occasion: string;
  items: RecommendedSong[];
  degraded: boolean;
};

export async function discoveryPlaylists(
  db: DB,
  room: Room,
): Promise<PlaylistMeta[]> {
  const ordered = prioritizePlaylists(room.settings);
  const keys = ordered.slice(0, 18).map((p) => "pl-detail:" + p.id + ":");
  const { data } = await db
    .from("search_cache")
    .select("id,search_results")
    .in("id", keys)
    .gt("expires_at", new Date().toISOString());
  const cachedMap = new Map<string, ResolvedPlaylist>();
  for (const row of data || []) {
    const val = row.search_results as ResolvedPlaylist | undefined;
    if (val?.playlist?.id) cachedMap.set(val.playlist.id, val);
  }
  return ordered.map((p) => cachedMap.get(p.id)?.playlist || p);
}

export async function discoveryPlaylistDetail(
  db: DB,
  room: Room,
  id: string,
): Promise<ResolvedPlaylist> {
  const meta = playlistCatalog.find((p) => p.id === id);
  if (!meta) throw new ServiceError("Playlist not found.", 404);
  const { data } = await db
    .from("occasion_playlists")
    .select("playlist_id")
    .eq("occasion", room.settings.occasion)
    .in("language", room.settings.languages)
    .limit(1)
    .maybeSingle();
  const configured = meta.occasions?.includes(room.settings.occasion)
    ? data?.playlist_id || undefined
    : undefined;
  return resolvePlaylist(db, meta, configured);
}

function matchRank(song: Song, title: string, artist: string) {
  const words = (title + " " + artist)
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  if (!words?.length) return true;
  const info = (song.title + " " + song.artist).toLowerCase();
  return (
    words.filter((w) => info.includes(w)).length >=
    Math.ceil(words.length * 0.5)
  );
}

export async function occasionFeed(
  db: DB,
  room: Room,
  refresh = false,
): Promise<OccasionFeed> {
  const occLabel =
    room.settings.occasion === "Custom Occasion"
      ? room.settings.customOccasion || "Custom Occasion"
      : room.settings.occasion;
  const cacheKey = "occ-feed:" + room.id + ":" + room.version;
  const avoid = new Set([
    ...(room.current ? [room.current.song.videoId] : []),
    ...room.queue.map((i) => i.song.videoId),
    ...room.recent,
    ...room.history
      .filter((h) => h.decision === "rejected")
      .map((h) => h.song.videoId),
  ]);
  const filterItems = (items: RecommendedSong[]) =>
    items.filter((i) => !avoid.has(i.videoId));

  const readCache = async (ignoreExpiry = false) => {
    const q = db
      .from("search_cache")
      .select("search_results")
      .eq("id", cacheKey);
    const { data } = await (ignoreExpiry
      ? q
      : q.gt("expires_at", new Date().toISOString())
    ).maybeSingle();
    return (data?.search_results as OccasionFeed | undefined) || null;
  };

  if (!refresh) {
    const hit = await readCache();
    if (hit) {
      const available = filterItems(hit.items);
      if (available.length >= 4)
        return { ...hit, occasion: occLabel, items: available };
    }
  }

  return lock(
    db,
    "occ-lock:" + room.id + ":" + room.version,
    async () => {
      const prior = await readCache(true);
      if (!refresh && prior) {
        const available = filterItems(prior.items);
        if (available.length >= 4)
          return { ...prior, occasion: occLabel, items: available };
      }

      const excludeTitles = refresh
        ? (prior?.items || []).map((i) => i.title)
        : [];
      const seen = new Set(avoid);
      const items: RecommendedSong[] = [];
      let degraded = false;

      try {
        const res = await occasionRecommendations(room, excludeTitles);
        const recs = res.recommendations;
        for (let i = 0; i < recs.length && items.length < 12; i += 4) {
          const batch = recs.slice(i, i + 4);
          const resolved = await Promise.allSettled(
            batch.map(async (r) => ({
              rec: r,
              songs: await search(db, r.search_query),
            })),
          );
          for (const entry of resolved) {
            if (entry.status !== "fulfilled") continue;
            const { rec, songs } = entry.value;
            const pick =
              songs.find(
                (s) =>
                  !seen.has(s.videoId) && matchRank(s, rec.title, rec.artist),
              ) || songs.find((s) => !seen.has(s.videoId));
            if (!pick) continue;
            seen.add(pick.videoId);
            items.push({
              ...pick,
              language: rec.language || pick.language,
              mood: rec.mood,
              reason: rec.reason,
              aiRecommended: true,
            });
          }
        }
      } catch {
        degraded = true;
      }

      if (items.length === 0 && prior) {
        const available = filterItems(prior.items);
        if (available.length > 0)
          return { occasion: occLabel, items: available, degraded };
      }

      if (items.length === 0) {
        degraded = true;
        for (const query of fallbackQueries(room)) {
          try {
            const songs = await search(db, query);
            for (const s of songs) {
              if (!seen.has(s.videoId) && items.length < 10) {
                seen.add(s.videoId);
                items.push({
                  ...s,
                  reason: "Matched to " + occLabel,
                  aiRecommended: false,
                });
              }
            }
          } catch {
            /* Continue through fallback queries if one search fails. */
          }
        }
      }

      const payload: OccasionFeed = { occasion: occLabel, items, degraded };
      if (items.length > 0) {
        await db
          .from("search_cache")
          .upsert({
            id: cacheKey,
            search_results: payload,
            created_at: new Date().toISOString(),
            expires_at: inHours(1),
          })
          .then(
            () => {},
            () => {},
          );
      }
      return payload;
    },
    45,
  );
}

export async function addPlaylistTracks(
  db: DB,
  actor: string,
  room: Room,
  playlistId: string,
) {
  const detail = await discoveryPlaylistDetail(db, room, playlistId);
  const existing = new Set([
    ...(room.current ? [room.current.song.videoId] : []),
    ...room.queue.map((i) => i.song.videoId),
    ...room.history
      .filter((h) => h.decision === "review_required")
      .map((h) => h.song.videoId),
  ]);
  const candidates = detail.tracks
    .filter((t) => !existing.has(t.videoId))
    .slice(0, 10);
  let added = 0;
  let skipped = detail.tracks.length - candidates.length;
  for (const song of candidates) {
    try {
      await record(db, actor, room, song, "Host Music");
      added++;
    } catch {
      skipped++;
    }
  }
  return { added, skipped, playlist: detail.playlist };
}
