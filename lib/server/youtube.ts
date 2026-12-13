import { z } from "zod";
import { cached, digest, ServiceError, type DB } from "./db";
import type { Song } from "../model";
import type { PlaylistMeta } from "../playlists";
const snippet = z.object({
  title: z.string(),
  channelTitle: z.string(),
  description: z.string().optional(),
  defaultAudioLanguage: z.string().optional(),
  thumbnails: z.record(z.string(), z.object({ url: z.url() })),
  categoryId: z.string().optional(),
  liveBroadcastContent: z.string().optional(),
});
const video = z.object({
  id: z.string(),
  snippet,
  contentDetails: z.object({
    duration: z.string(),
    contentRating: z.record(z.string(), z.string()).optional(),
  }),
  status: z.object({
    embeddable: z.boolean(),
    privacyStatus: z.string(),
    uploadStatus: z.string().optional(),
  }),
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
  if (!res.ok)
    throw new ServiceError(
      res.status === 403
        ? "YouTube search is unavailable. Check the API key or daily quota."
        : "YouTube could not complete the request.",
      503,
    );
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
  return z
    .object({ items: z.array(video) })
    .parse(data)
    .items.filter(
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
        "",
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
        items: z.array(z.object({ id: z.object({ videoId: z.string() }) })),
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
export function playlist(db: DB, id: string) {
  return cached(db, "playlist:" + id, async () => {
    const list = await yt("playlistItems", {
      part: "contentDetails",
      maxResults: "25",
      playlistId: id,
    });
    const ids = z
      .object({
        items: z.array(
          z.object({ contentDetails: z.object({ videoId: z.string() }) }),
        ),
      })
      .parse(list);
    return videos(ids.items.map((v) => v.contentDetails.videoId));
  });
}
export type ResolvedPlaylist = {
  playlist: PlaylistMeta;
  tracks: Song[];
};
export function resolvePlaylist(
  db: DB,
  meta: PlaylistMeta,
  configuredId?: string,
): Promise<ResolvedPlaylist> {
  return cached(
    db,
    "pl-detail:" + meta.id + ":" + (configuredId || ""),
    async () => {
      let youtubePlaylistId = configuredId || meta.youtubePlaylistId || "";
      let art = meta.art;
      let description = meta.description;
      let trackCount = meta.trackCount;
      let tracks: Song[] = [];

      if (!youtubePlaylistId) {
        try {
          const found = await yt("search", {
            part: "snippet",
            type: "playlist",
            maxResults: "3",
            q: meta.query,
          });
          const parsed = z
            .object({
              items: z.array(
                z.object({
                  id: z.object({ playlistId: z.string() }),
                  snippet: z.object({
                    title: z.string(),
                    description: z.string().optional(),
                    thumbnails: z
                      .record(z.string(), z.object({ url: z.url() }))
                      .optional(),
                  }),
                }),
              ),
            })
            .parse(found);
          const pick = parsed.items[0];
          if (pick) {
            youtubePlaylistId = pick.id.playlistId;
            art =
              pick.snippet.thumbnails?.high?.url ||
              pick.snippet.thumbnails?.medium?.url ||
              pick.snippet.thumbnails?.default?.url ||
              art;
            if (pick.snippet.description?.trim())
              description = pick.snippet.description.trim().slice(0, 220);
          }
        } catch {
          /* Fall back to track search if playlist search is unavailable. */
        }
      }

      if (youtubePlaylistId) {
        try {
          const plInfo = await yt("playlists", {
            part: "snippet,contentDetails",
            id: youtubePlaylistId,
          });
          const info = z
            .object({
              items: z.array(
                z.object({
                  snippet: z.object({
                    description: z.string().optional(),
                    thumbnails: z
                      .record(z.string(), z.object({ url: z.url() }))
                      .optional(),
                  }),
                  contentDetails: z.object({ itemCount: z.number() }).optional(),
                }),
              ),
            })
            .parse(plInfo).items[0];
          if (info) {
            trackCount = info.contentDetails?.itemCount ?? trackCount;
            art =
              info.snippet.thumbnails?.high?.url ||
              info.snippet.thumbnails?.medium?.url ||
              art;
            if (info.snippet.description?.trim())
              description = info.snippet.description.trim().slice(0, 220);
          }
          tracks = await playlist(db, youtubePlaylistId);
        } catch {
          /* Fall back to song search below when playlist cannot be read. */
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
      };
    },
    12,
  );
}
