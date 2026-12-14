"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Check, ChevronRight, Settings2 } from "lucide-react";
import { Dialog, Toggle, Appearance, Segmented } from "./Controls";
import { SetupFields } from "./Pickers";
import {
  backgroundAudioSupported,
  loadPlaybackPrefs,
  mediaSessionSupported,
  savePlaybackPrefs,
  wakeLockSupported,
  type PlaybackPrefs,
} from "@/lib/mediaSession";
import { settingsSchema, type Room, type Settings } from "@/lib/model";
import type { Action } from "@/hooks/useRoom";
export function SettingsPanel({
  r,
  demo,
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
  act: Action;
  close: () => void;
  notify: (s: string) => void;
  share: () => void;
  end: () => void;
  adaptive: boolean;
  setAdaptive: (v: boolean) => void;
}) {
  const [s, set] = useState<Settings>(r.settings),
    [section, setSection] = useState("Room"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [filter, setFilter] = useState("Pending"),
    [prefs, setPrefs] = useState<PlaybackPrefs>(() => loadPlaybackPrefs());
  const updatePrefs = (patch: Partial<PlaybackPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    savePlaybackPrefs(next);
  };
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
