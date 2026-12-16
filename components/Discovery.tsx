"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Check,
  ChevronRight,
  Disc3,
  ListPlus,
  LoaderCircle,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Dialog } from "./Controls";
import { api } from "@/lib/client";
import { demoSongs } from "@/lib/demo";
import {
  playlistCatalog,
  prioritizePlaylists,
  type PlaylistCategory,
  type PlaylistMeta,
} from "@/lib/playlists";
import { formatTime, type Room, type Song } from "@/lib/model";
import type { Action } from "@/hooks/useRoom";

type RecommendedSong = Song & {
  mood?: string;
  reason?: string;
  aiRecommended: boolean;
};

type OccasionFeed = {
  occasion: string;
  items: RecommendedSong[];
  degraded?: boolean;
  error?: string;
};

type PlaylistDetail = {
  playlist: PlaylistMeta;
  tracks: Song[];
  nextPageToken?: string;
};

export function Discovery({
  room,
  demo,
  host,
  act,
  notify,
  addingId,
  addedIds,
  onAddSong,
}: {
  room: Room;
  demo: boolean;
  host: boolean;
  act: Action;
  notify: (msg: string) => void;
  addingId: string;
  addedIds: Set<string>;
  onAddSong: (song: Song) => Promise<void>;
}) {
  const [hydrated, setHydrated] = useState<Map<string, PlaylistMeta>>(
    () => new Map(),
  );
  const [seeAll, setSeeAll] = useState(false);
  const [category, setCategory] = useState<"All" | PlaylistCategory>("All");
  const [activePlaylist, setActivePlaylist] = useState<PlaylistMeta | null>(
    null,
  );
  const [detail, setDetail] = useState<PlaylistDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);

  const [feed, setFeed] = useState<OccasionFeed | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState("");

  const occLabel =
    room.settings.occasion === "Custom Occasion"
      ? room.settings.customOccasion || "Custom Occasion"
      : room.settings.occasion;

  const playlists = useMemo(
    () =>
      prioritizePlaylists(room.settings).map((p) => hydrated.get(p.id) || p),
    [hydrated, room.settings],
  );

  const criteriaKey = [
    room.id,
    room.version,
    room.settings.occasion,
    room.settings.customOccasion,
    room.settings.languages.join(","),
    room.settings.preferences,
  ].join("|");

  useEffect(() => {
    if (demo) return;
    let active = true;
    api<PlaylistMeta[]>(
      "music/playlists?" + new URLSearchParams({ code: room.code }),
    )
      .then((list) => {
        if (active && Array.isArray(list) && list.length)
          setHydrated(new Map(list.map((p) => [p.id, p])));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [room.code, criteriaKey, demo]);

  const currentVideoId = room.current?.song.videoId;
  const demoFeed = useMemo<OccasionFeed>(
    () => ({
      occasion: occLabel,
      items: demoSongs
        .slice(4)
        .concat(demoSongs.slice(0, 4))
        .filter(
          (s) =>
            s.videoId !== currentVideoId &&
            !room.queue.some((q) => q.song.videoId === s.videoId),
        )
        .map((s) => ({
          ...s,
          reason: "Matched to " + occLabel,
          aiRecommended: room.settings.aiFilter,
        })),
    }),
    [currentVideoId, occLabel, room.queue, room.settings.aiFilter],
  );

  const loadFeed = useCallback(
    async (refresh = false) => {
      if (demo) {
        setFeed(demoFeed);
        return;
      }
      setFeedLoading(true);
      setFeedError("");
      try {
        const result = refresh
          ? await api<OccasionFeed>("ai/occasion-recommendations", {
              code: room.code,
              refresh: true,
            })
          : await api<OccasionFeed>(
              "ai/occasion-recommendations?" +
                new URLSearchParams({ code: room.code }),
            );
        setFeed(result);
      } catch (e) {
        setFeedError((e as Error).message);
      } finally {
        setFeedLoading(false);
      }
    },
    [demo, demoFeed, room.code],
  );

  useEffect(() => {
    if (demo) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setFeedLoading(true);
      setFeedError("");
      api<OccasionFeed>(
        "ai/occasion-recommendations?" +
          new URLSearchParams({ code: room.code }),
      )
        .then((res) => {
          if (active) setFeed(res);
        })
        .catch((e) => {
          if (active) setFeedError((e as Error).message);
        })
        .finally(() => {
          if (active) setFeedLoading(false);
        });
    });
    return () => {
      active = false;
    };
  }, [criteriaKey, demo, room.code]);

  async function openPlaylist(meta: PlaylistMeta) {
    setActivePlaylist(meta);
    setDetail(null);
    setDetailError("");
    setSeeAll(false);
    if (demo) {
      setDetail({
        playlist: { ...meta, trackCount: 6 },
        tracks: demoSongs.slice(0, 6),
      });
      return;
    }
    setDetailLoading(true);
    try {
      const res = await api<PlaylistDetail>(
        "music/playlist?" +
          new URLSearchParams({ code: room.code, id: meta.id }),
      );
      setDetail(res);
      setHydrated((prev) => new Map(prev).set(meta.id, res.playlist));
    } catch (e) {
      setDetailError((e as Error).message);
    } finally {
      setDetailLoading(false);
    }
  }

  async function loadMorePlaylistTracks() {
    if (!activePlaylist || !detail?.nextPageToken || pageLoading || demo)
      return;
    setPageLoading(true);
    setDetailError("");
    try {
      const res = await api<PlaylistDetail>(
        "music/playlist?" +
          new URLSearchParams({
            code: room.code,
            id: activePlaylist.id,
            pageToken: detail.nextPageToken,
          }),
      );
      setDetail((prev) => {
        if (!prev) return res;
        const existing = new Set(prev.tracks.map((t) => t.videoId));
        return {
          playlist: res.playlist,
          tracks: [
            ...prev.tracks,
            ...res.tracks.filter((t) => !existing.has(t.videoId)),
          ],
          nextPageToken: res.nextPageToken,
        };
      });
    } catch (e) {
      setDetailError((e as Error).message);
    } finally {
      setPageLoading(false);
    }
  }

  async function addWholePlaylist() {
    if (!activePlaylist || bulkBusy) return;
    setBulkBusy(true);
    try {
      if (demo) {
        let count = 0;
        for (const t of (detail?.tracks || []).slice(0, 4)) {
          const already =
            t.videoId === room.current?.song.videoId ||
            room.queue.some((q) => q.song.videoId === t.videoId);
          if (!already) {
            await act("music/add", { videoId: t.videoId });
            count++;
          }
        }
        notify(
          count
            ? `Added ${count} track${count === 1 ? "" : "s"} to Playing Next.`
            : "All tracks are already queued or playing.",
        );
        return;
      }
      const res = await act("music/add-playlist", {
        playlistId: activePlaylist.id,
      });
      const added = Number(res.added || 0);
      notify(
        added
          ? `Added ${added} track${added === 1 ? "" : "s"} to Playing Next.`
          : "All tracks are already queued or playing.",
      );
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBulkBusy(false);
    }
  }

  async function setAsFallback() {
    if (!detail?.playlist.youtubePlaylistId || bulkBusy) return;
    setBulkBusy(true);
    try {
      await act("rooms/settings", {
        settings: {
          ...room.settings,
          playlist: detail.playlist.youtubePlaylistId,
        },
        version: room.version,
      });
      notify("Fallback playlist updated.");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBulkBusy(false);
    }
  }

  const activeVideoIds = useMemo(() => {
    const s = new Set<string>(room.recent);
    if (currentVideoId) s.add(currentVideoId);
    for (const q of room.queue) s.add(q.song.videoId);
    return s;
  }, [currentVideoId, room.queue, room.recent]);

  const queuedIds = useMemo(() => {
    const s = new Set<string>(addedIds);
    if (currentVideoId) s.add(currentVideoId);
    for (const q of room.queue) s.add(q.song.videoId);
    return s;
  }, [addedIds, currentVideoId, room.queue]);

  const activeFeed = demo ? demoFeed : feed;

  const visibleRecommendations = useMemo(
    () =>
      (activeFeed?.items || []).filter(
        (item) => !activeVideoIds.has(item.videoId),
      ),
    [activeFeed, activeVideoIds],
  );

  const filteredCatalog = useMemo(() => {
    const base = playlists.length ? playlists : playlistCatalog;
    return category === "All"
      ? base
      : base.filter((p) => p.category === category);
  }, [category, playlists]);

  return (
    <div className="discovery">
      <section className="discovery-section" aria-label="Explore Playlists">
        <div className="discovery-head">
          <h3>Explore Playlists</h3>
          <button
            type="button"
            className="text-button"
            onClick={() => setSeeAll(true)}
          >
            See All <ChevronRight size={14} />
          </button>
        </div>
        <div className="playlist-carousel">
          {playlists.slice(0, 14).map((p) => (
            <motion.button
              type="button"
              key={p.id}
              className="playlist-card"
              whileHover={{ y: -2, scale: 1.015 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => openPlaylist(p)}
            >
              <div className="playlist-art">
                <img src={p.art} alt="" loading="lazy" />
                {p.trackCount ? (
                  <span className="playlist-count">{p.trackCount}</span>
                ) : null}
              </div>
              <strong>{p.title}</strong>
              <small>{p.description}</small>
            </motion.button>
          ))}
        </div>
      </section>

      <section
        className="discovery-section"
        aria-label="Recommended for This Occasion"
      >
        <div className="discovery-head">
          <div>
            <h3>
              <Sparkles size={15} className="accent" />
              <span>✦ Recommended for This Occasion</span>
            </h3>
            <small>Based on: {occLabel}</small>
          </div>
          <button
            type="button"
            className="text-button"
            disabled={feedLoading}
            onClick={() => void loadFeed(true)}
          >
            <RefreshCw size={13} className={feedLoading ? "spin" : ""} />
            Refresh
          </button>
        </div>

        {feedLoading && !visibleRecommendations.length && (
          <div className="skeleton" role="status">
            Curating tracks for {occLabel}…
          </div>
        )}
        {feedError && !visibleRecommendations.length && (
          <p className="error" role="alert">
            {feedError}
          </p>
        )}
        {activeFeed?.degraded && activeFeed.error && (
          <p className="hint" role="status">
            {activeFeed.error} Showing curated occasion tracks.
          </p>
        )}
        {!feedLoading && !visibleRecommendations.length && (
          <div className="empty">
            <Disc3 size={22} />
            <p>No recommendations ready right now.</p>
            <button
              type="button"
              className="text-button"
              onClick={() => void loadFeed(true)}
            >
              <RefreshCw size={13} />
              Refresh recommendations
            </button>
          </div>
        )}
        <div className="track-list">
          {visibleRecommendations.map((s, idx) => {
            const isAdded = queuedIds.has(s.videoId);
            return (
              <motion.div
                key={s.videoId}
                className="track"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  type: "spring",
                  stiffness: 360,
                  damping: 30,
                  delay: Math.min(idx * 0.025, 0.18),
                }}
              >
                <img src={s.art} alt="" loading="lazy" />
                <div className="track-text">
                  <strong>{s.title}</strong>
                  <small>{s.artist}</small>
                  {s.aiRecommended && (
                    <span className="ai-badge">AI Recommended</span>
                  )}
                </div>
                {s.duration > 0 && <small>{formatTime(s.duration)}</small>}
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  className={"icon-button" + (isAdded ? " added-check" : "")}
                  aria-label={"Add " + s.title}
                  disabled={!!addingId || isAdded}
                  onClick={() => void onAddSong(s)}
                >
                  {addingId === s.videoId ? (
                    <LoaderCircle size={16} className="spin" />
                  ) : isAdded ? (
                    <motion.span
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{
                        type: "spring",
                        stiffness: 500,
                        damping: 24,
                      }}
                    >
                      <Check size={16} />
                    </motion.span>
                  ) : (
                    <Plus size={16} />
                  )}
                </motion.button>
              </motion.div>
            );
          })}
        </div>
      </section>

      {seeAll && (
        <Dialog title="Explore Playlists" onClose={() => setSeeAll(false)}>
          <div className="chips playlist-tabs">
            {(["All", "Occasion", "Language", "Mood", "Popular"] as const).map(
              (c) => (
                <button
                  type="button"
                  key={c}
                  className={"chip " + (category === c ? "chosen" : "")}
                  onClick={() => setCategory(c)}
                >
                  {c}
                </button>
              ),
            )}
          </div>
          <div className="playlist-grid">
            {filteredCatalog.map((p) => (
              <button
                type="button"
                key={p.id}
                className="playlist-card"
                onClick={() => openPlaylist(p)}
              >
                <div className="playlist-art">
                  <img src={p.art} alt="" loading="lazy" />
                </div>
                <strong>{p.title}</strong>
                <small>{p.category}</small>
              </button>
            ))}
          </div>
        </Dialog>
      )}

      {activePlaylist && (
        <Dialog
          title={detail?.playlist.title || activePlaylist.title}
          onClose={() => setActivePlaylist(null)}
        >
          <div className="playlist-hero">
            <img
              src={detail?.playlist.art || activePlaylist.art}
              alt=""
              className="playlist-hero-art"
            />
            <div className="playlist-hero-meta">
              <span className="source-tag">{activePlaylist.category}</span>
              <p>{detail?.playlist.description || activePlaylist.description}</p>
              {detail?.playlist.trackCount ? (
                <small>{detail.playlist.trackCount} tracks</small>
              ) : null}
            </div>
          </div>

          {host && detail && detail.tracks.length > 0 && (
            <div className="playlist-host-actions">
              <button
                type="button"
                className="primary"
                disabled={bulkBusy}
                onClick={() => void addWholePlaylist()}
              >
                {bulkBusy ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <ListPlus size={15} />
                )}
                Add playlist
              </button>
              {detail.playlist.youtubePlaylistId && (
                <button
                  type="button"
                  className="secondary"
                  disabled={
                    bulkBusy ||
                    room.settings.playlist === detail.playlist.youtubePlaylistId
                  }
                  onClick={() => void setAsFallback()}
                >
                  {room.settings.playlist === detail.playlist.youtubePlaylistId
                    ? "Fallback active"
                    : "Set as fallback"}
                </button>
              )}
            </div>
          )}

          {detailLoading && (
            <div className="skeleton" role="status">
              Loading playlist tracks…
            </div>
          )}
          {detailError && (
            <p className="error" role="alert">
              {detailError}
            </p>
          )}
          {detail && (
            <div className="track-list">
              {detail.tracks.map((s) => {
                const isAdded = queuedIds.has(s.videoId);
                return (
                  <div key={s.videoId} className="track">
                    <img src={s.art} alt="" loading="lazy" />
                    <div className="track-text">
                      <strong>{s.title}</strong>
                      <small>{s.artist}</small>
                    </div>
                    {s.duration > 0 && <small>{formatTime(s.duration)}</small>}
                    <button
                      type="button"
                      className={"icon-button" + (isAdded ? " added-check" : "")}
                      aria-label={"Add " + s.title}
                      disabled={!!addingId || isAdded}
                      onClick={() => void onAddSong(s)}
                    >
                      {addingId === s.videoId ? (
                        <LoaderCircle size={16} className="spin" />
                      ) : isAdded ? (
                        <Check size={16} />
                      ) : (
                        <Plus size={16} />
                      )}
                    </button>
                  </div>
                );
              })}
              {detail.nextPageToken && (
                <button
                  type="button"
                  className="secondary block"
                  disabled={pageLoading}
                  onClick={() => void loadMorePlaylistTracks()}
                >
                  {pageLoading ? (
                    <>
                      <LoaderCircle size={15} className="spin" />
                      Loading more songs…
                    </>
                  ) : (
                    "Load more songs"
                  )}
                </button>
              )}
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
