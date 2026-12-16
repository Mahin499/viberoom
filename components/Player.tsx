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
  addHostAudioFiles,
  AUDIO_TRACKS_EVENT,
  clearMediaSession,
  getHostAudioTracks,
  loadPlaybackMode,
  loadPlaybackPrefs,
  MODE_EVENT,
  PREFS_EVENT,
  syncMediaSession,
  wakeLockSupported,
  type HostAudioTrack,
  type PlaybackMode,
  type PlaybackPrefs,
} from "@/lib/mediaSession";
import { formatTime, type Room } from "@/lib/model";
import type { Action } from "@/hooks/useRoom";

export type AiDjStatus = {
  phase:
    | "idle"
    | "initializing"
    | "searching"
    | "preparing"
    | "ready"
    | "fallback"
    | "error";
  message: string;
};

export function Player({
  r,
  act,
  demo,
  owned,
  notify,
  onAiStatus,
  onOpenSettings,
}: {
  r: Room;
  act: Action;
  demo: boolean;
  owned: boolean;
  notify: (s: string) => void;
  onAiStatus?: (status: AiDjStatus) => void;
  onOpenSettings?: (section?: string) => void;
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
    [prefs, setPrefs] = useState<PlaybackPrefs>(() => loadPlaybackPrefs()),
    [mode, setMode] = useState<PlaybackMode>(() => loadPlaybackMode()),
    [audioTracks, setAudioTracks] = useState<HostAudioTrack[]>(() =>
      getHostAudioTracks(),
    ),
    [audioIndex, setAudioIndex] = useState(0);
  const wasPlayingBeforeHide = useRef(false);
  const activeAudio =
    !demo && mode === "audio"
      ? audioTracks[audioIndex % Math.max(1, audioTracks.length)] || null
      : null;
  const live = useRef({
    r,
    act,
    notify,
    owned,
    prefs,
    mode,
    audioTracks,
    audioIndex,
    onAiStatus,
  });
  useEffect(() => {
    live.current = {
      r,
      act,
      notify,
      owned,
      prefs,
      mode,
      audioTracks,
      audioIndex,
      onAiStatus,
    };
  }, [r, act, notify, owned, prefs, mode, audioTracks, audioIndex, onAiStatus]);
  useEffect(() => {
    const syncPrefs = () => {
      setPrefs(loadPlaybackPrefs());
      setMode(loadPlaybackMode());
    };
    const syncTracks = () => setAudioTracks(getHostAudioTracks());
    window.addEventListener(PREFS_EVENT, syncPrefs);
    window.addEventListener(MODE_EVENT, syncPrefs);
    window.addEventListener("storage", syncPrefs);
    window.addEventListener(AUDIO_TRACKS_EVENT, syncTracks);
    return () => {
      window.removeEventListener(PREFS_EVENT, syncPrefs);
      window.removeEventListener(MODE_EVENT, syncPrefs);
      window.removeEventListener("storage", syncPrefs);
      window.removeEventListener(AUDIO_TRACKS_EVENT, syncTracks);
    };
  }, []);
  const reportAi = useCallback((next: AiDjStatus) => {
    live.current.onAiStatus?.(next);
  }, []);
  const advance = useCallback(async (op: string, id?: string) => {
    const { r, act, owned, notify, mode, audioTracks } = live.current;
    if (!demo && mode === "audio") {
      if (audioTracks.length > 0) {
        setAudioIndex((i) => (i + 1) % audioTracks.length);
      }
      return;
    }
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
  }, [demo]);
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
        if (p && p.kind === "audio" && !demo && live.current.mode === "audio") {
          setPlaying(p.playing());
          if (p.playing()) setIssue("");
          return;
        }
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
          : mode === "audio"
            ? audioProvider(
                events,
                (id) =>
                  live.current.audioTracks.find((t) => t.id === id)?.url || "",
              )
            : await youtubeProvider(target.current!, events, ctrl.signal);
        if (ctrl.signal.aborted) {
          if (demo || mode === "audio") instance.destroy();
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
  }, [owned, demo, mode, retry, advance]);
  const track = r.current;
  useEffect(() => {
    const p = provider.current;
    if (!ready || !p) return;
    if (!demo && mode === "audio") {
      if (!activeAudio) {
        loaded.current = "";
        p.pause();
        return;
      }
      if (loaded.current === activeAudio.id) return;
      loaded.current = activeAudio.id;
      p.load(activeAudio.id, 0, true);
      return;
    }
    const c = track;
    if (!c) {
      loaded.current = "";
      p.pause();
      return;
    }
    if (loaded.current === c.id) return;
    loaded.current = c.id;
    p.load(c.song.videoId, c.position, c.playing);
  }, [track, activeAudio, demo, mode, ready]);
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
      const { r: curRoom, prefs: curPrefs, mode: curMode, audioTracks: curAudio, audioIndex: curIdx } =
        live.current;
      const curSong =
        !demo && curMode === "audio"
          ? (() => {
              const a = curAudio[curIdx % Math.max(1, curAudio.length)];
              return a
                ? {
                    videoId: a.id,
                    title: a.title,
                    artist: a.artist,
                    art: a.art,
                    duration: curDur,
                  }
                : null;
            })()
          : curRoom.current?.song || null;
      if (curPrefs.lockScreenControls && curSong) {
        syncMediaSession({
          enabled: true,
          song: curSong,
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
      if (!demo && curMode === "youtube" && ++tick % 12 === 0 && isPlaying && curRoom.current)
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
    const mediaSong =
      !demo && mode === "audio"
        ? activeAudio
          ? {
              videoId: activeAudio.id,
              title: activeAudio.title,
              artist: activeAudio.artist,
              art: activeAudio.art,
              duration,
            }
          : null
        : track?.song || null;
    if (!owned || !mediaSong) {
      clearMediaSession();
      return;
    }
    const album =
      r.settings.customOccasion || r.settings.occasion || "VibeRoom";
    syncMediaSession({
      enabled: prefs.lockScreenControls,
      song: mediaSong,
      album,
      playing,
      position: provider.current?.time() || track?.position || 0,
      duration:
        provider.current?.duration() ||
        (!demo && mode === "audio" ? duration : track?.song.duration || 0),
      onPlay: () => {
        if (provider.current && (live.current.r.current || activeAudio))
          provider.current.play();
      },
      onPause: () => provider.current?.pause(),
      onNext: () => void advance("admin-skip"),
      onSeek: provider.current?.seek
        ? (sec) => provider.current?.seek?.(sec)
        : undefined,
    });
    return () => {
      clearMediaSession();
    };
  }, [
    owned,
    demo,
    mode,
    activeAudio,
    prefs.lockScreenControls,
    track,
    playing,
    duration,
    r.settings.occasion,
    r.settings.customOccasion,
    advance,
  ]);
  useEffect(() => () => clearMediaSession(), []);
  useEffect(() => {
    if (
      !owned ||
      !prefs.keepScreenAwake ||
      !playing ||
      r.status !== "open" ||
      !wakeLockSupported()
    )
      return;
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
  }, [owned, prefs.keepScreenAwake, playing, r.status]);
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
  const initInFlight = useRef(false);
  const activeTrack = r.current?.id;
  const version = r.version;
  const queueCount = r.queue.length;
  const readyCount = (r.preparedNext ? 1 : 0) + (r.bufferCount || 0);
  const [aiStatus, setAiStatus] = useState<AiDjStatus>({
    phase: "idle",
    message: "",
  });
  const setStatusAndReport = useCallback(
    (next: AiDjStatus) => {
      setAiStatus(next);
      reportAi(next);
    },
    [reportAi],
  );
  useEffect(() => {
    if (!owned || demo || mode === "audio") return;
    let active = true;
    async function ensure() {
      if (initInFlight.current || !active) return;
      initInFlight.current = true;
      try {
        const { r, act } = live.current;
        if (((r as Room & { failures?: number }).failures ?? 0) >= 3) {
          setIssue(
            "Playback stopped after three unavailable videos. Add a song and select Start music.",
          );
          setStatusAndReport({
            phase: "error",
            message: "AI unavailable — using fallback playlist.",
          });
          return;
        }
        if (!r.current) {
          if (r.queue.length === 0 && readyCount < 2) {
            setStatusAndReport({
              phase: "initializing",
              message: "Initializing AI DJ...",
            });
          }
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
          setStatusAndReport({
            phase: "searching",
            message: "Finding songs for your occasion...",
          });
          const result = (await act("ai/recommend")) as {
            prepared?: number;
            readyCount?: number;
            exhausted?: boolean;
            aiUsed?: boolean;
            aiError?: string | null;
          };
          if (!active) return;
          const totalReady = Number(
            result.readyCount ??
              (live.current.r.preparedNext ? 1 : 0) +
                (live.current.r.bufferCount || 0),
          );
          if (!live.current.r.current && totalReady > 0) {
            setStatusAndReport({
              phase: "preparing",
              message: "Preparing music...",
            });
            await act("playback/start", { expected: null });
          }
          if (!active) return;
          const after = live.current.r;
          const hasPrepared =
            totalReady > 0 ||
            Boolean(after.preparedNext) ||
            (after.bufferCount || 0) > 0 ||
            Number(result.prepared || 0) > 0;
          if (result.aiError && hasPrepared) {
            setStatusAndReport({
              phase: "fallback",
              message: "AI unavailable — using fallback playlist.",
            });
          } else if (hasPrepared && (result.aiUsed || !after.settings.aiDj)) {
            setStatusAndReport({
              phase: "ready",
              message: "AI DJ Ready.",
            });
          } else if (!after.current && !hasPrepared) {
            setStatusAndReport({
              phase: "fallback",
              message: "AI unavailable — using fallback playlist.",
            });
            setIssue(
              result.exhausted
                ? "No unplayed automatic tracks are available. Add a song manually or adjust occasion settings."
                : result.aiError ||
                    "No automatic track is ready. Check pending approvals or add a song.",
            );
          }
        } else if (buffered > 0) {
          setStatusAndReport({
            phase: "ready",
            message: "AI DJ Ready.",
          });
        }
      } catch (e) {
        if (active) {
          setIssue((e as Error).message);
          setStatusAndReport({
            phase: "fallback",
            message: "AI unavailable — using fallback playlist.",
          });
        }
      } finally {
        initInFlight.current = false;
        if (active) setWorking(false);
      }
    }
    void ensure();
    const t = setInterval(ensure, 12000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [owned, demo, mode, activeTrack, version, queueCount, readyCount, setStatusAndReport]);
  async function play() {
    if (!owned) return;
    if (issue && !ready) {
      setRetry((v) => v + 1);
      return;
    }
    if (!demo && mode === "audio") {
      if (!activeAudio) {
        notify("Select audio files to play in Background Audio Mode.");
        return;
      }
      if (playing) provider.current?.pause();
      else provider.current?.play();
      return;
    }
    if (!r.current) {
      try {
        setWorking(true);
        setStatusAndReport({
          phase: "preparing",
          message: "Preparing music...",
        });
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
  const displayedSong = !demo && mode === "audio" ? activeAudio : r.current?.song;
  const displayedSource =
    !demo && mode === "audio"
      ? "Background Audio"
      : r.current
        ? r.current.source === "AI DJ"
          ? "✦ AI DJ"
          : r.current.source
        : "";
  return (
    <section className="panel player-panel">
      <div
        className="player-stage"
        style={
          demo || !owned || mode === "audio"
            ? {
                backgroundImage:
                  "linear-gradient(0deg,#09090bba,transparent),url(" +
                  (displayedSong?.art || "/art/turntable.jpg") +
                  ")",
              }
            : undefined
        }
      >
        {!demo && owned && mode === "youtube" ? (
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
          key={(!demo && mode === "audio" ? activeAudio?.id : r.current?.id) || "idle"}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
        >
          <h2>{displayedSong?.title || "Ready when you are"}</h2>
          <p>
            {displayedSong?.artist ||
              (!demo && mode === "audio"
                ? "Select licensed audio files below for screen-off background playback."
                : "Add a song or let the room DJ choose.")}
          </p>
          {displayedSource && (
            <span className="source-tag">{displayedSource}</span>
          )}
        </motion.div>
        {!demo && owned && mode === "audio" && (
          <div className="audio-mode-bar">
            <label className="secondary audio-picker">
              Choose Audio Files ({audioTracks.length})
              <input
                type="file"
                accept="audio/*"
                multiple
                onChange={(e) => {
                  if (e.target.files?.length) {
                    addHostAudioFiles(e.target.files);
                    notify("Loaded local audio tracks for background playback.");
                    e.target.value = "";
                  }
                }}
              />
            </label>
            {onOpenSettings && (
              <button
                type="button"
                className="secondary"
                onClick={() => onOpenSettings("Playback")}
              >
                Playback settings
              </button>
            )}
          </div>
        )}
        <progress
          value={elapsed}
          max={duration || 1}
          aria-label="Playback progress"
        />
        <div className="time-row">
          <span>{formatTime(elapsed)}</span>
          <span>−{formatTime(Math.max(0, duration - elapsed))}</span>
        </div>
        <div className="transport">
          <motion.button
            whileTap={{ scale: 0.96 }}
            whileHover={{ scale: 1.015 }}
            className="primary"
            onClick={play}
            disabled={
              !owned ||
              (mode === "youtube" &&
                ((working && !r.current) || (!!r.current && !ready && !issue))) ||
              (mode === "audio" && !demo && !activeAudio)
            }
          >
            {working && !r.current && mode === "youtube" ? (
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
            disabled={
              !owned ||
              (!demo && mode === "audio" ? audioTracks.length < 2 : !r.current)
            }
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
        {!demo && mode === "youtube" && prefs.backgroundPlayback && (
          <p className="hint">
            YouTube Mode plays in the visible player and may pause when the
            screen locks. Keep Screen Awake or switch to Background Audio Mode in
            Playback settings.
          </p>
        )}
        {issue && (
          <p className="hint" role="status">
            {issue}
          </p>
        )}
        {!issue && aiStatus.message && mode === "youtube" && !demo && (
          <p className="hint" role="status">
            {aiStatus.message}
          </p>
        )}
      </div>
    </section>
  );
}
