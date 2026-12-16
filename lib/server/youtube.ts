import { z } from "zod";
import { cached, digest, ServiceError, type DB } from "./db";
import type { Song } from "../model";
import type { PlaylistMeta } from "../playlists";
const snippet = z.object({
  title: z.string(),
  channelTitle: z.string().default("YouTube"),
  description: z.string().optional(),
  defaultAudioLanguage: z.string().optional(),
  thumbnails: z
    .record(z.string(), z.object({ url: z.url() }))
    .optional()
    .default({}),
  categoryId: z.string().optional(),
  liveBroadcastContent: z.string().optional(),
});
const video = z.object({
  id: z.string(),
  snippet,
  contentDetails: z
    .object({
      duration: z.string().optional().default("PT0S"),
      contentRating: z.record(z.string(), z.string()).optional(),
    })
    .optional()
    .default({ duration: "PT0S" }),
  status: z
    .object({
      embeddable: z.boolean().optional().default(true),
      privacyStatus: z.string().optional().default("public"),
      uploadStatus: z.string().optional(),
    })
    .optional()
    .default({ embeddable: true, privacyStatus: "public" }),
});
export async function yt(path: string, params: Record<string, string>) {
  if (!process.env.YOUTUBE_API_KEY)
    throw new ServiceError("YouTube search needs a server API key.", 503);
  const url = new URL("https://www.googleapis.com/youtube/v3/" + path);
  url.search = new URLSearchParams({
    ...params,
    key: process.env.YOUTUBE_API_KEY,
  }).toString();
  let res;
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(7500),
      cache: "no-store",
    });
  } catch {
    throw new ServiceError(
      "YouTube could not be reached. Try again shortly.",
      503,
    );
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: { message?: string; errors?: { reason?: string }[] };
    } | null;
    const reason = body?.error?.errors?.[0]?.reason || "";
    console.error("[VibeRoom:YouTube]", path, res.status, reason);
    if (res.status === 403 && /quota/i.test(reason + (body?.error?.message || "")))
      throw new ServiceError(
        "YouTube daily quota exceeded. Check Google Cloud quota.",
        429,
      );
    if (res.status === 403)
      throw new ServiceError(
        "YouTube search is unavailable. Check the API key or daily quota.",
        503,
      );
    if (res.status === 400)
      throw new ServiceError(
        "YouTube rejected the request. Check the API key or playlist ID.",
        400,
      );
    if (res.status === 404)
      throw new ServiceError("That playlist or video was not found.", 404);
    throw new ServiceError("YouTube could not complete the request.", 503);
  }
  return res.json();
}
function seconds(value: string) {
  const m = value.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  return m
    ? Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)
    : 0;
}
async function videos(ids: string[]): Promise<Song[]> {
  if (!ids.length) return [];
  const data = await yt("videos", {
    part: "snippet,contentDetails,status",
    id: ids.join(","),
  });
  const rawItems = z
    .object({ items: z.array(z.unknown()).default([]) })
    .parse(data).items;
  const parsed: z.infer<typeof video>[] = [];
  for (const raw of rawItems) {
    const res = video.safeParse(raw);
    if (res.success) parsed.push(res.data);
  }
  return parsed
    .filter(
      (v) =>
        v.status.embeddable &&
        v.status.privacyStatus === "public" &&
        v.snippet.liveBroadcastContent !== "live" &&
        seconds(v.contentDetails.duration) > 0,
    )
    .map((v) => ({
      videoId: v.id,
      title: v.snippet.title,
      artist: v.snippet.channelTitle,
      art:
        v.snippet.thumbnails.high?.url ||
        v.snippet.thumbnails.medium?.url ||
        v.snippet.thumbnails.default?.url ||
        "https://i.ytimg.com/vi/" + v.id + "/hqdefault.jpg",
      duration: seconds(v.contentDetails.duration),
      description: (v.snippet.description || "").slice(0, 1100),
      language: v.snippet.defaultAudioLanguage || "unknown",
      genre: v.snippet.categoryId === "10" ? "Music" : "Unknown",
    }));
}
export function rank(song: Song, q: string) {
  const title = song.title.toLowerCase(),
    artist = song.artist.toLowerCase();
  return (
    (artist.endsWith(" - topic")
      ? 90
      : /official audio|official album/.test(title)
        ? 68
        : /official music video|official video/.test(title)
          ? 48
          : 0) +
    (title.includes(q.toLowerCase()) ? 20 : 0) -
    (/reaction|review|tutorial/.test(title) ? 120 : 0) -
    (!q.toLowerCase().includes("remix") && title.includes("remix") ? 40 : 0)
  );
}
export function search(db: DB, query: string) {
  const q = query.trim().replace(/\s+/g, " ");
  return cached(db, "search:" + digest(q.toLowerCase()), async () => {
    const list = await yt("search", {
      part: "snippet",
      type: "video",
      videoCategoryId: "10",
      videoEmbeddable: "true",
      videoSyndicated: "true",
      maxResults: "12",
      q,
    });
    const ids = z
      .object({
        items: z
          .array(z.object({ id: z.object({ videoId: z.string() }) }))
          .default([]),
      })
      .parse(list)
      .items.map((v) => v.id.videoId);
    return (await videos(ids))
      .filter((s) => rank(s, q) > -90)
      .sort((a, b) => rank(b, q) - rank(a, q))
      .slice(0, 8);
  });
}
export function verified(db: DB, id: string) {
  return cached(
    db,
    "video:" + id,
    async () => {
      const [s] = await videos([id]);
      if (!s)
        throw new ServiceError(
          "That video is unavailable or cannot be embedded.",
          422,
        );
      return s;
    },
    24,
  );
}
export type PlaylistPage = {
  tracks: Song[];
  nextPageToken?: string;
};
export function playlistPage(
  db: DB,
  id: string,
  pageToken = "",
): Promise<PlaylistPage> {
  return cached(
    db,
    "playlist-page:" + id + ":" + pageToken,
    async () => {
      const params: Record<string, string> = {
        part: "contentDetails",
        maxResults: "25",
        playlistId: id,
      };
      if (pageToken) params.pageToken = pageToken;
      const list = await yt("playlistItems", params);
      const parsed = z
        .object({
          nextPageToken: z.string().optional(),
          items: z.array(z.unknown()).default([]),
        })
        .parse(list);
      const itemSchema = z.object({
        contentDetails: z.object({ videoId: z.string() }),
      });
      const ids: string[] = [];
      for (const raw of parsed.items) {
        const res = itemSchema.safeParse(raw);
        if (res.success) ids.push(res.data.contentDetails.videoId);
      }
      const tracks = await videos(ids);
      return { tracks, nextPageToken: parsed.nextPageToken };
    },
    6,
  );
}
export function playlist(db: DB, id: string) {
  return cached(db, "playlist:" + id, async () => {
    const page = await playlistPage(db, id);
    return page.tracks;
  });
}
export type ResolvedPlaylist = {
  playlist: PlaylistMeta;
  tracks: Song[];
  nextPageToken?: string;
};
export async function resolvePlaylist(
  db: DB,
  meta: PlaylistMeta,
  configuredId?: string,
  pageToken = "",
): Promise<ResolvedPlaylist> {
  if (pageToken) {
    const first = await resolvePlaylist(db, meta, configuredId, "");
    if (!first.playlist.youtubePlaylistId) {
      return { playlist: first.playlist, tracks: [] };
    }
    const page = await playlistPage(
      db,
      first.playlist.youtubePlaylistId,
      pageToken,
    );
    return {
      playlist: first.playlist,
      tracks: page.tracks,
      nextPageToken: page.nextPageToken,
    };
  }
  return cached(
    db,
    "pl-detail:" + meta.id + ":" + (configuredId || ""),
    async () => {
      let youtubePlaylistId = configuredId || meta.youtubePlaylistId || "";
      let art = meta.art;
      let description = meta.description;
      let trackCount = meta.trackCount;
      let tracks: Song[] = [];
      let nextPageToken: string | undefined;

      const candidateIds: string[] = [];
      const candidateMeta = new Map<
        string,
        { art?: string; description?: string }
      >();

      if (youtubePlaylistId) {
        candidateIds.push(youtubePlaylistId);
      } else {
        const found = await yt("search", {
          part: "snippet",
          type: "playlist",
          maxResults: "3",
          q: meta.query,
        });
        const rawItems = z
          .object({ items: z.array(z.unknown()).default([]) })
          .parse(found).items;
        const itemSchema = z.object({
          id: z.object({ playlistId: z.string() }),
          snippet: z.object({
            title: z.string(),
            description: z.string().optional(),
            thumbnails: z
              .record(z.string(), z.object({ url: z.url() }))
              .optional(),
          }),
        });
        for (const raw of rawItems) {
          const res = itemSchema.safeParse(raw);
          if (!res.success) continue;
          const pid = res.data.id.playlistId;
          candidateIds.push(pid);
          candidateMeta.set(pid, {
            art:
              res.data.snippet.thumbnails?.high?.url ||
              res.data.snippet.thumbnails?.medium?.url ||
              res.data.snippet.thumbnails?.default?.url,
            description: res.data.snippet.description?.trim().slice(0, 220),
          });
        }
      }

      for (const pid of candidateIds) {
        try {
          const plInfo = await yt("playlists", {
            part: "snippet,contentDetails",
            id: pid,
          });
          const info = z
            .object({
              items: z
                .array(
                  z.object({
                    snippet: z.object({
                      description: z.string().optional(),
                      thumbnails: z
                        .record(z.string(), z.object({ url: z.url() }))
                        .optional(),
                    }),
                    contentDetails: z
                      .object({ itemCount: z.number() })
                      .optional(),
                  }),
                )
                .default([]),
            })
            .parse(plInfo).items[0];
          const page = await playlistPage(db, pid);
          if (page.tracks.length > 0) {
            youtubePlaylistId = pid;
            tracks = page.tracks;
            nextPageToken = page.nextPageToken;
            const cMeta = candidateMeta.get(pid);
            trackCount = info?.contentDetails?.itemCount ?? tracks.length;
            art =
              info?.snippet.thumbnails?.high?.url ||
              info?.snippet.thumbnails?.medium?.url ||
              cMeta?.art ||
              art;
            const desc =
              info?.snippet.description?.trim().slice(0, 220) ||
              cMeta?.description;
            if (desc) description = desc;
            break;
          }
        } catch (err) {
          if (err instanceof ServiceError && [400, 429].includes(err.status))
            throw err;
        }
      }

      if (tracks.length < 4) {
        const searched = await search(db, meta.query);
        const seen = new Set(tracks.map((t) => t.videoId));
        for (const s of searched) {
          if (!seen.has(s.videoId)) {
            seen.add(s.videoId);
            tracks.push(s);
          }
        }
      }

      if (!tracks.length)
        throw new ServiceError(
          "No embeddable songs were found for this playlist.",
          404,
        );

      if (!art.startsWith("http") && tracks[0]?.art) art = tracks[0].art;
      return {
        playlist: {
          ...meta,
          art,
          description,
          trackCount: trackCount || tracks.length,
          youtubePlaylistId: youtubePlaylistId || undefined,
        },
        tracks: tracks.slice(0, 25),
        nextPageToken,
      };
    },
    12,
  );
}

export async function checkYouTubeHealth(db: DB): Promise<{
  status: "Connected" | "Disconnected" | "Error" | "Rate Limit Reached";
  detail: string;
}> {
  if (!process.env.YOUTUBE_API_KEY)
    return { status: "Error", detail: "YOUTUBE_API_KEY is not configured." };
  try {
    const hit = await db
      .from("search_cache")
      .select("search_results")
      .eq("id", "health:youtube")
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (hit.data?.search_results) {
      return hit.data.search_results as {
        status: "Connected" | "Disconnected" | "Error" | "Rate Limit Reached";
        detail: string;
      };
    }
    await yt("videos", { part: "id", id: "dQw4w9WgXcQ" });
    const ok = {
      status: "Connected" as const,
      detail: "YouTube Data API v3 reachable.",
    };
    await db
      .from("search_cache")
      .upsert({
        id: "health:youtube",
        search_results: ok,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 180000).toISOString(),
      })
      .then(
        () => {},
        () => {},
      );
    return ok;
  } catch (err) {
    if (err instanceof ServiceError) {
      if (err.status === 429 || /quota/i.test(err.message))
        return { status: "Rate Limit Reached", detail: err.message };
      if (err.status === 400 || /key/i.test(err.message))
        return { status: "Error", detail: err.message };
      return { status: "Disconnected", detail: err.message };
    }
    return { status: "Disconnected", detail: "YouTube API check failed." };
  }
}
