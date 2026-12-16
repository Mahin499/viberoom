import type { Song } from "./model";

export type PlaybackMode = "youtube" | "audio";

export type HostAudioTrack = {
  id: string;
  title: string;
  artist: string;
  url: string;
  duration: number;
  art: string;
};

export const AUDIO_TRACKS_EVENT = "viberoom:audio-tracks";
export const MODE_EVENT = "viberoom:playback-mode";
const MODE_KEY = "viberoom:playback-mode";
let hostTracks: HostAudioTrack[] = [];

export function loadPlaybackMode(): PlaybackMode {
  if (typeof window === "undefined") return "youtube";
  try {
    return window.localStorage.getItem(MODE_KEY) === "audio"
      ? "audio"
      : "youtube";
  } catch {
    return "youtube";
  }
}

export function savePlaybackMode(mode: PlaybackMode) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MODE_KEY, mode);
    window.dispatchEvent(new Event(MODE_EVENT));
  } catch {}
}

export function getHostAudioTracks(): HostAudioTrack[] {
  return hostTracks;
}

export function addHostAudioFiles(files: FileList | File[]): HostAudioTrack[] {
  const added: HostAudioTrack[] = [];
  for (const file of Array.from(files)) {
    const clean = file.name.replace(/\.[^.]+$/, "").trim() || "Audio Track";
    const dash = clean.indexOf(" - ");
    const artist = dash > 0 ? clean.slice(0, dash).trim() : "Host Audio";
    const title = dash > 0 ? clean.slice(dash + 3).trim() : clean;
    const track: HostAudioTrack = {
      id:
        "local-" +
        Date.now().toString(36) +
        "-" +
        Math.random().toString(36).slice(2, 7),
      title,
      artist,
      url: URL.createObjectURL(file),
      duration: 0,
      art: "/art/turntable.jpg",
    };
    added.push(track);
  }
  hostTracks = [...hostTracks, ...added];
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUDIO_TRACKS_EVENT));
  }
  return hostTracks;
}

export function removeHostAudioTrack(id: string): HostAudioTrack[] {
  const target = hostTracks.find((t) => t.id === id);
  if (target) {
    try {
      URL.revokeObjectURL(target.url);
    } catch {}
  }
  hostTracks = hostTracks.filter((t) => t.id !== id);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUDIO_TRACKS_EVENT));
  }
  return hostTracks;
}

export function clearHostAudioTracks() {
  for (const t of hostTracks) {
    try {
      URL.revokeObjectURL(t.url);
    } catch {}
  }
  hostTracks = [];
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUDIO_TRACKS_EVENT));
  }
}

export type PlaybackPrefs = {
  backgroundPlayback: boolean;
  lockScreenControls: boolean;
  keepScreenAwake: boolean;
};

const PREFS_KEY = "vr-playback-prefs";
export const PREFS_EVENT = "vr-playback-prefs-change";

export function mediaSessionSupported() {
  return typeof navigator !== "undefined" && "mediaSession" in navigator;
}

export function wakeLockSupported() {
  return typeof navigator !== "undefined" && "wakeLock" in navigator;
}

export function backgroundAudioSupported() {
  return typeof window !== "undefined" && typeof Audio !== "undefined";
}

export function defaultPlaybackPrefs(): PlaybackPrefs {
  return {
    backgroundPlayback: backgroundAudioSupported(),
    lockScreenControls: mediaSessionSupported(),
    keepScreenAwake: false,
  };
}

export function loadPlaybackPrefs(): PlaybackPrefs {
  const base = defaultPlaybackPrefs();
  if (typeof window === "undefined") return base;
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<PlaybackPrefs>;
    return {
      backgroundPlayback:
        typeof parsed.backgroundPlayback === "boolean"
          ? parsed.backgroundPlayback && backgroundAudioSupported()
          : base.backgroundPlayback,
      lockScreenControls:
        typeof parsed.lockScreenControls === "boolean"
          ? parsed.lockScreenControls && mediaSessionSupported()
          : base.lockScreenControls,
      keepScreenAwake:
        typeof parsed.keepScreenAwake === "boolean"
          ? parsed.keepScreenAwake && wakeLockSupported()
          : base.keepScreenAwake,
    };
  } catch {
    return base;
  }
}

export function savePlaybackPrefs(prefs: PlaybackPrefs) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent(PREFS_EVENT, { detail: prefs }));
  } catch {}
}

export type MediaSessionHandlers = {
  enabled: boolean;
  song: Song | null;
  album: string;
  playing: boolean;
  position: number;
  duration: number;
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onSeek?: (time: number) => void;
};

function clearActions() {
  if (!mediaSessionSupported()) return;
  const ms = navigator.mediaSession;
  for (const action of ["play", "pause", "nexttrack", "seekto"] as const) {
    try {
      ms.setActionHandler(action, null);
    } catch {}
  }
}

export function syncMediaSession({
  enabled,
  song,
  album,
  playing,
  position,
  duration,
  onPlay,
  onPause,
  onNext,
  onSeek,
}: MediaSessionHandlers) {
  if (!mediaSessionSupported()) return;
  const ms = navigator.mediaSession;

  if (!enabled || !song) {
    try {
      ms.metadata = null;
      ms.playbackState = "none";
    } catch {}
    clearActions();
    return;
  }

  try {
    const artSrc = song.art || "/icons/icon-512.png";
    const absoluteArt =
      typeof window !== "undefined" && artSrc.startsWith("/")
        ? window.location.origin + artSrc
        : artSrc;
    if (typeof MediaMetadata !== "undefined") {
      ms.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist || "VibeRoom",
        album: album || "VibeRoom",
        artwork: [
          { src: absoluteArt, sizes: "192x192", type: "image/jpeg" },
          { src: absoluteArt, sizes: "512x512", type: "image/jpeg" },
        ],
      });
    }
    ms.playbackState = playing ? "playing" : "paused";
    if (
      typeof ms.setPositionState === "function" &&
      Number.isFinite(duration) &&
      duration > 0
    ) {
      const clamped = Math.max(0, Math.min(position || 0, duration));
      ms.setPositionState({
        duration,
        playbackRate: 1,
        position: clamped,
      });
    }
  } catch {}

  const bind = (
    action: MediaSessionAction,
    handler: MediaSessionActionHandler | null,
  ) => {
    try {
      ms.setActionHandler(action, handler);
    } catch {}
  };

  bind("play", onPlay);
  bind("pause", onPause);
  bind("nexttrack", onNext);
  bind(
    "seekto",
    onSeek
      ? (details) => {
          if (typeof details.seekTime === "number") onSeek(details.seekTime);
        }
      : null,
  );
}

export function clearMediaSession() {
  if (!mediaSessionSupported()) return;
  try {
    navigator.mediaSession.metadata = null;
    navigator.mediaSession.playbackState = "none";
  } catch {}
  clearActions();
}
