"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Disc3,
  Headphones,
  LoaderCircle,
  Pause,
  Play,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { LiveBars } from "./Controls";
import {
  audioProvider,
  youtubeProvider,
  type PlaybackProvider,
} from "@/lib/player";
import {
  clearMediaSession,
  loadPlaybackPrefs,
  PREFS_EVENT,
  syncMediaSession,
  wakeLockSupported,
  type PlaybackPrefs,
} from "@/lib/mediaSession";
import { formatTime, type Room } from "@/lib/model";
import type { Action } from "@/hooks/useRoom";
export function Player({
  r,
  act,
  demo,
  owned,
  notify,
}: {
  r: Room;
  act: Action;
  demo: boolean;
  owned: boolean;
  notify: (s: string) => void;
}) {
  const target = useRef<HTMLDivElement>(null),
    provider = useRef<PlaybackProvider | null>(null),
    loaded = useRef(""),
    busy = useRef(false);
  const [ready, setReady] = useState(false),
    [playing, setPlaying] = useState(false),
    [elapsed, setElapsed] = useState(0),
    [duration, setDuration] = useState(0),
    [vol, setVol] = useState(75),
    [retry, setRetry] = useState(0),
    [issue, setIssue] = useState(""),
    [working, setWorking] = useState(false),
    [prefs, setPrefs] = useState<PlaybackPrefs>(() => loadPlaybackPrefs());
  const wasPlayingBeforeHide = useRef(false);
  const live = useRef({ r, act, notify, owned, prefs });
  useEffect(() => {
    live.current = { r, act, notify, owned, prefs };
  }, [r, act, notify, owned, prefs]);
  useEffect(() => {
    const syncPrefs = () => setPrefs(loadPlaybackPrefs());
    window.addEventListener(PREFS_EVENT, syncPrefs);
    window.addEventListener("storage", syncPrefs);
    return () => {
      window.removeEventListener(PREFS_EVENT, syncPrefs);
      window.removeEventListener("storage", syncPrefs);
    };
  }, []);
  const advance = useCallback(async (op: string, id?: string) => {
    const { r, act, owned, notify } = live.current;
    if (
      busy.current ||
      !owned ||
      !r.current ||
      (id && id !== r.current.song.videoId)
    )
      return;
    busy.current = true;
    try {
      await act("playback/" + op, { expected: r.current.id });
    } catch (e) {
      notify((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, []);
  useEffect(() => {
    if (!owned) return;
    const ctrl = new AbortController();
    let instance: PlaybackProvider | undefined;
    const events = {
      ended: (id: string) => void advance("ended", id),
      error: (id: string) => {
        live.current.notify(
          "This track is unavailable. Moving to the next song.",
        );
        void advance("error", id);
      },
      blocked: () => {
        setIssue("Select Start music to enable playback.");
        const c = live.current.r.current;
        if (c)
          void live.current
            .act("playback/sync", {
              expected: c.id,
              playing: false,
              position: provider.current?.time() || c.position,
            })
            .catch(() => {});
      },
      state: () => {
        const p = provider.current,
          c = live.current.r.current;
        if (p && c && loaded.current === c.id) {
          setPlaying(p.playing());
          if (p.playing()) setIssue("");
          void live.current
            .act("playback/sync", {
              expected: c.id,
              playing: p.playing(),
              position: p.time(),
            })
            .catch(() => {});
        }
      },
    };
    async function init() {
      try {
        instance = demo
          ? audioProvider(events, () => "/audio/demo.wav")
          : await youtubeProvider(target.current!, events, ctrl.signal);
        if (ctrl.signal.aborted) {
          if (demo) instance.destroy();
          return;
        }
        provider.current = instance;
        setReady(true);
        setIssue("");
      } catch (e) {
        if (!ctrl.signal.aborted) setIssue((e as Error).message);
      }
    }
    void init();
    return () => {
      if (instance) {
        instance.destroy();
      }
      ctrl.abort();
      provider.current = null;
      loaded.current = "";
      setReady(false);
      setPlaying(false);
    };
  }, [owned, demo, retry, advance]);
  const track = r.current;
  useEffect(() => {
    const p = provider.current;
    if (!ready || !p) return;
    const c = track;
    if (!c) {
      loaded.current = "";
      p.pause();
      return;
    }
    if (loaded.current === c.id) return;
    loaded.current = c.id;
    p.load(c.song.videoId, c.position, c.playing);
  }, [track, ready]);
  useEffect(() => {
    if (!owned) return;
    let tick = 0;
    const t = setInterval(() => {
      const p = provider.current;
      if (!p) return;
      const curTime = p.time();
      const curDur =
        p.duration() || live.current.r.current?.song.duration || 0;
      const isPlaying = p.playing();
      setElapsed(curTime);
      setDuration(curDur);
      setPlaying(isPlaying);
      const { r: curRoom, prefs: curPrefs } = live.current;
      if (curPrefs.lockScreenControls && curRoom.current) {
        syncMediaSession({
          enabled: true,
          song: curRoom.current.song,
          album:
            curRoom.settings.customOccasion || curRoom.settings.occasion,
          playing: isPlaying,
          position: curTime,
          duration: curDur,
          onPlay: () => provider.current?.play(),
          onPause: () => provider.current?.pause(),
          onNext: () => void advance("admin-skip"),
          onSeek: provider.current?.seek
            ? (sec) => provider.current?.seek?.(sec)
            : undefined,
        });
      }
      if (!demo && ++tick % 12 === 0 && isPlaying && curRoom.current)
        void live.current
          .act("playback/sync", {
            expected: curRoom.current.id,
            playing: true,
            position: curTime,
          })
          .catch(() => {});
    }, 1000);
    return () => clearInterval(t);
  }, [owned, demo, advance]);
  useEffect(() => {
    if (!owned) {
      clearMediaSession();
      return;
    }
    const album =
      r.settings.customOccasion || r.settings.occasion || "VibeRoom";
    syncMediaSession({
      enabled: prefs.lockScreenControls,
      song: track?.song || null,
      album,
      playing,
      position: provider.current?.time() || track?.position || 0,
      duration: provider.current?.duration() || track?.song.duration || 0,
      onPlay: () => {
        if (provider.current && live.current.r.current)
          provider.current.play();
      },
      onPause: () => provider.current?.pause(),
      onNext: () => void advance("admin-skip"),
      onSeek: provider.current?.seek
        ? (sec) => provider.current?.seek?.(sec)
        : undefined,
    });
    return () => {
      if (!track) clearMediaSession();
    };
  }, [
    owned,
    prefs.lockScreenControls,
    track,
    playing,
    r.settings.occasion,
    r.settings.customOccasion,
    advance,
  ]);
  useEffect(() => () => clearMediaSession(), []);
  useEffect(() => {
    if (!owned || !prefs.keepScreenAwake || !wakeLockSupported()) return;
    let active = true;
    let sentinel: WakeLockSentinel | null = null;
    async function acquire() {
      if (!active || document.hidden || sentinel) return;
      try {
        sentinel = await navigator.wakeLock.request("screen");
        sentinel.addEventListener("release", () => {
          sentinel = null;
        });
      } catch {}
    }
    const onVis = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVis);
      void sentinel?.release().catch(() => {});
      sentinel = null;
    };
  }, [owned, prefs.keepScreenAwake]);
  useEffect(() => {
    if (!owned) return;
    const onVis = () => {
      const p = provider.current;
      if (document.hidden) {
        wasPlayingBeforeHide.current = p?.playing() || false;
        return;
      }
      if (
        p &&
        p.kind === "youtube" &&
        live.current.prefs.backgroundPlayback &&
        wasPlayingBeforeHide.current &&
        !p.playing()
      ) {
        live.current.notify(
          "Embedded YouTube playback paused in the background. Keep VibeRoom visible or enable Keep Screen Awake.",
        );
      }
      wasPlayingBeforeHide.current = false;
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [owned]);
  useEffect(() => {
    provider.current?.volume(vol);
  }, [vol, ready]);
  // Prepare the next track outside the transaction. The DB always chooses user requests first.
  const lastDJ = useRef(0);
  const activeTrack = r.current?.id;
  const version = r.version;
  const queueCount = r.queue.length;
  const readyCount = (r.preparedNext ? 1 : 0) + (r.bufferCount || 0);
  useEffect(() => {
    if (!owned || demo) return;
    let active = true;
    let pending = false;
    async function ensure() {
      if (pending || !active) return;
      pending = true;
      try {
        const { r, act } = live.current;
        if (((r as Room & { failures?: number }).failures ?? 0) >= 3) {
          setIssue(
            "Playback stopped after three unavailable videos. Add a song and select Start music.",
          );
          return;
        }
        if (!r.current) {
          await act("playback/start", { expected: null });
        }
        const latest = live.current.r;
        const buffered =
          (latest.preparedNext ? 1 : 0) + (latest.bufferCount || 0);
        if (
          latest.queue.length === 0 &&
          buffered < 2 &&
          Date.now() - lastDJ.current > 4000
        ) {
          lastDJ.current = Date.now();
          setWorking(true);
          const result = await act("ai/recommend");
          if (!live.current.r.current) {
            await act("playback/start", { expected: null });
            if (!result.prepared && !live.current.r.current)
              setIssue(
                result.exhausted
                  ? "No unplayed automatic tracks are available. Add a song manually or adjust occasion settings."
                  : "No automatic track is ready. Check pending approvals or add a song.",
              );
          }
        }
      } catch (e) {
        if (active) setIssue((e as Error).message);
      } finally {
        pending = false;
        if (active) setWorking(false);
      }
    }
    void ensure();
    const t = setInterval(ensure, 12000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [owned, demo, activeTrack, version, queueCount, readyCount]);
  async function play() {
    if (!owned) return;
    if (issue && !ready) {
      setRetry((v) => v + 1);
      return;
    }
    if (!r.current) {
      try {
        setWorking(true);
        if (!r.queue.length && !demo) await act("ai/recommend");
        await act("playback/start", { expected: null });
      } catch (e) {
        notify((e as Error).message);
      } finally {
        setWorking(false);
      }
      return;
    }
    if (playing) provider.current?.pause();
    else provider.current?.play();
  }
  return (
    <section className="panel player-panel">
      <div
        className="player-stage"
        style={
          demo || !owned
            ? {
                backgroundImage:
                  "linear-gradient(0deg,#09090bba,transparent),url(" +
                  (r.current?.song.art || "/art/turntable.jpg") +
                  ")",
              }
            : undefined
        }
      >
        {!demo && owned ? (
          <div className="yt-container" ref={target} />
        ) : (
          <motion.span
            className="record-mark"
            animate={playing ? { rotate: 360 } : { rotate: 0 }}
            transition={
              playing
                ? { repeat: Infinity, duration: 9, ease: "linear" }
                : { duration: 0.4 }
            }
          >
            <Disc3 size={58} strokeWidth={1} />
          </motion.span>
        )}
      </div>
      <div className="player-body">
        <div className="mini-label accent">
          <Headphones size={13} /> NOW PLAYING
          {playing && <LiveBars active />}
        </div>
        <motion.div
          key={r.current?.id || "idle"}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
        >
          <h2>{r.current?.song.title || "Ready when you are"}</h2>
          <p>
            {r.current?.song.artist || "Add a song or let the room DJ choose."}
          </p>
          {r.current && (
            <span className="source-tag">
              {r.current.source === "AI DJ" ? "✦ AI DJ" : r.current.source}
            </span>
          )}
        </motion.div>
        <progress
          value={elapsed}
          max={duration || 1}
          aria-label="Playback progress"
        />
        <div className="time-row">
          <span>{formatTime(elapsed)}</span>
          <span>−{formatTime(duration - elapsed)}</span>
        </div>
        <div className="transport">
          <motion.button
            whileTap={{ scale: 0.96 }}
            whileHover={{ scale: 1.015 }}
            className="primary"
            onClick={play}
            disabled={
              !owned ||
              (working && !r.current) ||
              (!!r.current && !ready && !issue)
            }
          >
            {working && !r.current ? (
              <LoaderCircle className="spin" size={16} />
            ) : playing ? (
              <Pause size={16} />
            ) : (
              <Play size={16} />
            )}{" "}
            {playing ? "Pause" : "Start music"}
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.95 }}
            className="secondary"
            onClick={() => advance("admin-skip")}
            disabled={!owned || !r.current}
          >
            <SkipForward size={16} />
            Skip
          </motion.button>
          <label className="volume">
            {vol ? <Volume2 size={16} /> : <VolumeX size={16} />}
            <input
              aria-label="Volume"
              type="range"
              min="0"
              max="100"
              value={vol}
              onChange={(e) => setVol(+e.target.value)}
            />
          </label>
        </div>
        {!owned && (
          <p className="hint">
            Waiting for playback control. Only one host tab plays music.
          </p>
        )}
        {issue && (
          <p className="hint" role="status">
            {issue}
          </p>
        )}
        {working && <p className="hint">AI DJ is preparing music…</p>}
      </div>
    </section>
  );
}
