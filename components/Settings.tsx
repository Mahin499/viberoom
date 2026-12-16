"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Check, ChevronRight, RefreshCw, Settings2, Trash2 } from "lucide-react";
import { Dialog, Toggle, Appearance, Segmented } from "./Controls";
import { SetupFields } from "./Pickers";
import { api } from "@/lib/client";
import {
  addHostAudioFiles,
  AUDIO_TRACKS_EVENT,
  backgroundAudioSupported,
  getHostAudioTracks,
  loadPlaybackMode,
  loadPlaybackPrefs,
  mediaSessionSupported,
  removeHostAudioTrack,
  savePlaybackMode,
  savePlaybackPrefs,
  wakeLockSupported,
  type HostAudioTrack,
  type PlaybackMode,
  type PlaybackPrefs,
} from "@/lib/mediaSession";
import type { AiDjStatus } from "./Player";
import { settingsSchema, type Room, type Settings } from "@/lib/model";
import type { Action } from "@/hooks/useRoom";

type HealthBadge =
  | "Connected"
  | "Disconnected"
  | "Loading"
  | "Error"
  | "Rate Limit Reached"
  | "Unsupported";

type RemoteHealth = {
  status: "connected" | "disconnected" | "error" | "rate_limited";
  detail: string;
  model?: string;
};

type SystemStatusPayload = {
  checkedAt: string;
  services: {
    groq: RemoteHealth;
    youtube: RemoteHealth;
    database: RemoteHealth;
    playlists: RemoteHealth;
  };
  aiDj: {
    enabled: boolean;
    initialized: boolean;
    preparedNext: { title: string; artist: string } | null;
    bufferCount: number;
    schemaV3Ready: boolean;
  };
};

function mapBadge(s?: RemoteHealth["status"]): HealthBadge {
  if (s === "connected") return "Connected";
  if (s === "rate_limited") return "Rate Limit Reached";
  if (s === "disconnected") return "Disconnected";
  if (s === "error") return "Error";
  return "Loading";
}

export function SettingsPanel({
  r,
  demo,
  connected = true,
  aiStatus,
  initialSection = "Room",
  act,
  close,
  notify,
  share,
  end,
  adaptive,
  setAdaptive,
}: {
  r: Room;
  demo: boolean;
  connected?: boolean;
  aiStatus?: AiDjStatus;
  initialSection?: string;
  act: Action;
  close: () => void;
  notify: (s: string) => void;
  share: () => void;
  end: () => void;
  adaptive: boolean;
  setAdaptive: (v: boolean) => void;
}) {
  const [s, set] = useState<Settings>(r.settings),
    [section, setSection] = useState(initialSection),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [filter, setFilter] = useState("Pending"),
    [prefs, setPrefs] = useState<PlaybackPrefs>(() => loadPlaybackPrefs()),
    [mode, setMode] = useState<PlaybackMode>(() => loadPlaybackMode()),
    [audioTracks, setAudioTracks] = useState<HostAudioTrack[]>(() =>
      getHostAudioTracks(),
    ),
    [statusLoading, setStatusLoading] = useState(false),
    [statusError, setStatusError] = useState(""),
    [sysStatus, setSysStatus] = useState<SystemStatusPayload | null>(null);
  const updatePrefs = (patch: Partial<PlaybackPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    savePlaybackPrefs(next);
  };
  const changeMode = (label: "YouTube Mode" | "Background Audio Mode") => {
    const next: PlaybackMode =
      label === "Background Audio Mode" ? "audio" : "youtube";
    setMode(next);
    savePlaybackMode(next);
  };
  useEffect(() => {
    const onTracks = () => setAudioTracks(getHostAudioTracks());
    window.addEventListener(AUDIO_TRACKS_EVENT, onTracks);
    return () => window.removeEventListener(AUDIO_TRACKS_EVENT, onTracks);
  }, []);
  const liveStatusRef = useRef({
    act,
    bufferCount: r.bufferCount || 0,
    preparedNext: r.preparedNext || null,
    aiDj: r.settings.aiDj,
  });
  useEffect(() => {
    liveStatusRef.current = {
      act,
      bufferCount: r.bufferCount || 0,
      preparedNext: r.preparedNext || null,
      aiDj: r.settings.aiDj,
    };
  }, [act, r.bufferCount, r.preparedNext, r.settings.aiDj]);
  const refreshStatus = useCallback(
    async (retryAi = false) => {
      if (demo) {
        const snap = liveStatusRef.current;
        setSysStatus({
          checkedAt: new Date().toISOString(),
          services: {
            groq: { status: "connected", detail: "Simulation AI active" },
            youtube: { status: "connected", detail: "Simulation tracks ready" },
            database: { status: "connected", detail: "Local simulation state" },
            playlists: { status: "connected", detail: "Sample catalog ready" },
          },
          aiDj: {
            enabled: snap.aiDj,
            initialized: true,
            preparedNext: snap.preparedNext?.song || null,
            bufferCount: snap.bufferCount,
            schemaV3Ready: true,
          },
        });
        return;
      }
      setStatusLoading(true);
      setStatusError("");
      try {
        if (retryAi) {
          await liveStatusRef.current.act("ai/recommend").catch(() => {});
        }
        const res = await api<SystemStatusPayload>(
          "system/status?" + new URLSearchParams({ code: r.code }),
        );
        setSysStatus(res);
      } catch (e) {
        setStatusError((e as Error).message);
      } finally {
        setStatusLoading(false);
      }
    },
    [demo, r.code],
  );
  useEffect(() => {
    if (section !== "System Status") return;
    queueMicrotask(() => {
      void refreshStatus(false);
    });
  }, [section, refreshStatus]);
  const original = useRef(r.version);
  const originCode = demo
    ? new URLSearchParams(window.location.search).get("room")
    : null;
  const simulationLink = demo
    ? originCode && /^[A-Z0-9]{6}$/.test(originCode)
      ? "/host/" + originCode
      : "/"
    : "/demo?room=" + r.code;
  const change = (patch: Partial<Settings>) => set((v) => ({ ...v, ...patch }));
  const toggle = (
    label: string,
    key:
      | "aiDj"
      | "explicitFilter"
      | "adminOverride"
      | "hostBypass"
      | "aiFilter",
  ) => (
    <div className="setting-row">
      {label}
      <Toggle
        label={label}
        checked={s[key]}
        onChange={(v) => change({ [key]: v })}
      />
    </div>
  );

  async function save() {
    try {
      setError("");
      setBusy(true);
      const parsed = settingsSchema.safeParse(s);
      if (!parsed.success) throw Error(parsed.error.issues[0].message);
      await act("rooms/settings", { settings: s, version: original.current });
      notify("Room settings saved.");
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function review(id: string, approve: boolean) {
    try {
      setBusy(true);
      await act("moderation/" + (approve ? "approve" : "reject"), { id });
      notify(
        approve
          ? "Host approval received. Added to queue."
          : "Request rejected.",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Room settings" onClose={close}>
      <div className="settings-tabs">
        {[
          "Room",
          "Playback",
          "Moderation",
          "Reviews",
          "Appearance",
          "System Status",
          "Developer",
        ].map((t) => (
          <button
            className={"chip " + (section === t ? "chosen" : "")}
            key={t}
            onClick={() => {
              setError("");
              setSection(t);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <motion.div
        key={section}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
      >
        {section === "Room" && (
        <>
          <SetupFields s={s} change={change} />
          <button className="option" onClick={share}>
            Share room {r.code}
            <ChevronRight className="push" size={16} />
          </button>
          <button className="option danger" onClick={end}>
            End room
          </button>
        </>
      )}
      {section === "Playback" && (
        <>
          <div className="setting-block">
            <span className="setting-label">Playback Mode</span>
            <Segmented
              label="Playback Mode"
              options={["YouTube Mode", "Background Audio Mode"] as const}
              value={mode === "audio" ? "Background Audio Mode" : "YouTube Mode"}
              onChange={changeMode}
            />
            <small className="hint">
              {mode === "audio"
                ? "Plays host-selected local audio files through HTML5 Audio with screen-off and Bluetooth lock-screen controls."
                : "Uses the official embedded YouTube player. Screen-off playback follows platform YouTube restrictions."}
            </small>
          </div>
          {mode === "audio" && (
            <div className="setting-block">
              <label className="secondary audio-picker">
                Add Licensed / Local Audio Files
                <input
                  type="file"
                  accept="audio/*"
                  multiple
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      addHostAudioFiles(e.target.files);
                      notify("Audio files ready for background playback.");
                      e.target.value = "";
                    }
                  }}
                />
              </label>
              {audioTracks.length > 0 && (
                <div className="audio-track-list">
                  {audioTracks.map((t) => (
                    <div key={t.id} className="audio-track-item">
                      <span>
                        {t.title} · {t.artist}
                      </span>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={"Remove " + t.title}
                        onClick={() => removeHostAudioTrack(t.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {toggle("AI DJ", "aiDj")}
          <label>
            Fallback YouTube playlist ID
            <input
              value={s.playlist}
              onChange={(e) => change({ playlist: e.target.value })}
              placeholder="Use occasion presets"
            />
          </label>
          <label>
            Required skip votes
            <input
              type="number"
              min={1}
              max={100}
              value={s.skipThreshold}
              onChange={(e) =>
                change({ skipThreshold: Number(e.target.value) })
              }
            />
          </label>
          <div className="setting-row">
            <div>
              <span>Background Playback</span>
              <small>
                {backgroundAudioSupported()
                  ? "For HTML5 audio sources. Embedded YouTube follows platform background rules."
                  : "Not supported in this browser."}
              </small>
            </div>
            <Toggle
              label="Background Playback"
              checked={prefs.backgroundPlayback}
              disabled={!backgroundAudioSupported()}
              onChange={(v) => updatePrefs({ backgroundPlayback: v })}
            />
          </div>
          <div className="setting-row">
            <div>
              <span>Lock Screen Controls</span>
              <small>
                {mediaSessionSupported()
                  ? "Show artwork, Play/Pause and Next Song via Media Session."
                  : "Media Session API is not supported in this browser."}
              </small>
            </div>
            <Toggle
              label="Lock Screen Controls"
              checked={prefs.lockScreenControls}
              disabled={!mediaSessionSupported()}
              onChange={(v) => updatePrefs({ lockScreenControls: v })}
            />
          </div>
          <div className="setting-row">
            <div>
              <span>Keep Screen Awake</span>
              <small>
                {wakeLockSupported()
                  ? "Prevent screen sleep while the host player is open."
                  : "Screen Wake Lock is not supported in this browser."}
              </small>
            </div>
            <Toggle
              label="Keep Screen Awake"
              checked={prefs.keepScreenAwake}
              disabled={!wakeLockSupported()}
              onChange={(v) => updatePrefs({ keepScreenAwake: v })}
            />
          </div>
        </>
      )}
      {section === "Moderation" && (
        <>
          {toggle("AI song filter", "aiFilter")}
          <div className="setting-block">
            <span className="setting-label">Moderation mode</span>
            <Segmented
              label="Moderation mode"
              options={["Strict", "Balanced", "Relaxed"] as const}
              value={s.mode}
              onChange={(mode) => change({ mode })}
            />
          </div>
          {toggle("Explicit content filter", "explicitFilter")}
          {toggle("Administrator override", "adminOverride")}
          {toggle("Host add bypass", "hostBypass")}
          <label>
            Music preferences
            <textarea
              value={s.preferences}
              maxLength={600}
              placeholder="e.g. Family-friendly Malayalam music"
              onChange={(e) => change({ preferences: e.target.value })}
            />
          </label>
        </>
      )}
      {section === "Reviews" && (
        <>
          <div className="chips">
            {["Pending", "Rejected", "History"].map((v) => (
              <button
                key={v}
                className={"chip " + (filter === v ? "chosen" : "")}
                onClick={() => setFilter(v)}
              >
                {v}
              </button>
            ))}
          </div>
          {r.history.filter(
            (h) =>
              filter === "History" ||
              h.decision ===
                (filter === "Pending" ? "review_required" : "rejected"),
          ).length === 0 && <p className="hint">No requests here yet.</p>}
          {r.history
            .filter(
              (h) =>
                filter === "History" ||
                h.decision ===
                  (filter === "Pending" ? "review_required" : "rejected"),
            )
            .map((h) => (
              <div className="review" key={h.id}>
                <div className="track">
                  <img src={h.song.art} alt="" />
                  <div className="track-text">
                    <strong>{h.song.title}</strong>
                    <small>{h.song.artist}</small>
                  </div>
                </div>
                <small>
                  {h.manual ? "Host approved" : h.decision.replace("_", " ")} ·{" "}
                  {new Date(h.time).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </small>
                <p>{h.reason}</p>
                {h.score !== null && (
                  <small>
                    AI suitability {h.score}/100 · {h.confidence} confidence
                  </small>
                )}
                {h.decision !== "approved" && (
                  <div className="row">
                    <button
                      className="secondary"
                      disabled={
                        busy || (h.decision === "rejected" && !s.adminOverride)
                      }
                      onClick={() => review(h.id, true)}
                    >
                      <Check size={14} />
                      Approve
                    </button>
                    {h.decision !== "rejected" && (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => review(h.id, false)}
                      >
                        Reject
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
        </>
      )}
      {section === "Appearance" && (
        <>
          <div className="setting-row">
            Appearance
            <Appearance />
          </div>
          <div className="setting-row">
            Adaptive artwork colours
            <Toggle
              label="Adaptive artwork colours"
              checked={adaptive}
              onChange={setAdaptive}
            />
          </div>
        </>
      )}
      {section === "System Status" && (
        <>
          <div className="title-row">
            <small>Service health and playback diagnostics (no API keys shown).</small>
            <button
              type="button"
              className="secondary"
              disabled={statusLoading}
              onClick={() => void refreshStatus(true)}
            >
              <RefreshCw size={14} className={statusLoading ? "spin" : ""} />
              Retry
            </button>
          </div>
          {statusError && (
            <p className="error" role="alert">
              {statusError}
            </p>
          )}
          <div className="status-grid">
            {(
              [
                {
                  label: "Groq AI",
                  badge: statusLoading
                    ? "Loading"
                    : mapBadge(sysStatus?.services.groq.status),
                  detail:
                    sysStatus?.services.groq.detail || "Checking Groq service…",
                },
                {
                  label: "YouTube Data API",
                  badge: statusLoading
                    ? "Loading"
                    : mapBadge(sysStatus?.services.youtube.status),
                  detail:
                    sysStatus?.services.youtube.detail ||
                    "Checking YouTube quota…",
                },
                {
                  label: "Supabase Database",
                  badge: statusLoading
                    ? "Loading"
                    : mapBadge(sysStatus?.services.database.status),
                  detail: sysStatus
                    ? sysStatus.aiDj.schemaV3Ready
                      ? sysStatus.services.database.detail
                      : "Active (Migration 003 pending — cache buffer fallback active)"
                    : "Checking database…",
                },
                {
                  label: "Supabase Realtime",
                  badge: connected ? "Connected" : "Disconnected",
                  detail: connected
                    ? "Channel subscribed and presence active"
                    : "Reconnecting to realtime channel",
                },
                {
                  label: "AI DJ Initialization",
                  badge:
                    aiStatus?.phase === "error"
                      ? "Error"
                      : aiStatus?.phase === "initializing" ||
                          aiStatus?.phase === "searching" ||
                          aiStatus?.phase === "preparing"
                        ? "Loading"
                        : sysStatus?.aiDj.initialized ||
                            r.preparedNext ||
                            (r.bufferCount || 0) > 0
                          ? "Connected"
                          : r.settings.aiDj
                            ? "Disconnected"
                            : "Unsupported",
                  detail:
                    aiStatus?.message ||
                    (r.preparedNext
                      ? "AI DJ Ready."
                      : r.settings.aiDj
                        ? "Waiting for tracks"
                        : "AI DJ disabled in settings"),
                },
                {
                  label: "Playlist Service",
                  badge: statusLoading
                    ? "Loading"
                    : mapBadge(sysStatus?.services.playlists.status),
                  detail:
                    sysStatus?.services.playlists.detail ||
                    "Checking playlists…",
                },
                {
                  label: "Music Player",
                  badge:
                    mode === "audio"
                      ? audioTracks.length > 0
                        ? "Connected"
                        : "Disconnected"
                      : r.current
                        ? "Connected"
                        : "Loading",
                  detail:
                    mode === "audio"
                      ? `Background Audio Mode (${audioTracks.length} local tracks)`
                      : r.current
                        ? `YouTube Mode · ${r.current.song.title}`
                        : "YouTube Mode · Ready",
                },
                {
                  label: "Prepared Next Track",
                  badge:
                    r.preparedNext || sysStatus?.aiDj.preparedNext
                      ? "Connected"
                      : r.queue.length > 0
                        ? "Connected"
                        : "Disconnected",
                  detail:
                    r.preparedNext?.song.title ||
                    sysStatus?.aiDj.preparedNext?.title ||
                    (r.queue.length > 0
                      ? `Using Playing Next (${r.queue[0].song.title})`
                      : "None prepared yet"),
                },
                {
                  label: "AI Fallback Buffer",
                  badge:
                    (sysStatus?.aiDj.bufferCount ?? r.bufferCount ?? 0) > 0 ||
                    r.preparedNext
                      ? "Connected"
                      : "Disconnected",
                  detail: `${sysStatus?.aiDj.bufferCount ?? r.bufferCount ?? 0} backup tracks ready`,
                },
                {
                  label: "Background Playback Support",
                  badge: backgroundAudioSupported()
                    ? "Connected"
                    : "Unsupported",
                  detail:
                    mode === "audio"
                      ? "Supported for HTML5 audio files"
                      : "Supported for local/licensed audio (YouTube restricts background playback)",
                },
                {
                  label: "Screen Wake Lock Support",
                  badge: wakeLockSupported() ? "Connected" : "Unsupported",
                  detail: wakeLockSupported()
                    ? prefs.keepScreenAwake
                      ? "Enabled while playing & visible"
                      : "Available in Playback settings"
                    : "Browser does not expose navigator.wakeLock",
                },
                {
                  label: "Media Session Support",
                  badge: mediaSessionSupported() ? "Connected" : "Unsupported",
                  detail: mediaSessionSupported()
                    ? prefs.lockScreenControls
                      ? "Lock screen & Bluetooth controls enabled"
                      : "Available in Playback settings"
                    : "Browser does not expose navigator.mediaSession",
                },
              ] as { label: string; badge: HealthBadge; detail: string }[]
            ).map((row) => (
              <div className="status-card" key={row.label}>
                <div className="status-card-top">
                  <strong>{row.label}</strong>
                  <span
                    className={
                      "status-pill " +
                      row.badge.toLowerCase().replace(/[^a-z]+/g, "-")
                    }
                  >
                    {row.badge}
                  </span>
                </div>
                <small>{row.detail}</small>
              </div>
            ))}
          </div>
        </>
      )}
      {section === "Developer" && (
        <>
          <div className="setting-row">
            Simulation mode
            <Link
              href={simulationLink}
              className={"toggle " + (demo ? "on" : "")}
              role="switch"
              aria-checked={demo}
              aria-label="Simulation mode"
            >
              <span />
            </Link>
          </div>
          <p className="hint">
            The demo runs separately from live rooms.{" "}
            {demo
              ? originCode
                ? "Turn it off to return to your live room."
                : "Turn it off to return to room setup."
              : "Turn it off inside the demo to return here."}
          </p>
        </>
      )}
      </motion.div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {["Room", "Playback", "Moderation"].includes(section) && (
        <button className="primary block" disabled={busy} onClick={save}>
          <Settings2 size={15} />
          Save settings
        </button>
      )}
    </Dialog>
  );
}
