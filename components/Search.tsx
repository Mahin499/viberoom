"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Disc3,
  LoaderCircle,
  Plus,
  Search as SearchIcon,
  Sparkles,
} from "lucide-react";
import { Dialog } from "./Controls";
import { Discovery } from "./Discovery";
import { api } from "@/lib/client";
import { formatTime, type Room, type Song } from "@/lib/model";
import { demoSongs } from "@/lib/demo";
import type { Action } from "@/hooks/useRoom";
export function Search({
  room,
  demo,
  host,
  act,
  notify,
}: {
  room: Room;
  demo: boolean;
  host: boolean;
  act: Action;
  notify: (msg: string) => void;
}) {
  const code = room.code;
  const aiFilter = room.settings.aiFilter;
  const [query, setQuery] = useState(""),
    [songs, setSongs] = useState<Song[]>([]),
    [loading, setLoading] = useState(false),
    [searched, setSearched] = useState(false),
    [error, setError] = useState(""),
    [adding, setAdding] = useState(""),
    [addedIds, setAddedIds] = useState<Set<string>>(() => new Set()),
    [rejected, setRejected] = useState("");
  async function find(assisted = false) {
    if (loading || query.trim().length < 2) return;
    setLoading(true);
    setError("");
    setSearched(true);
    try {
      let q = query.trim();
      if (assisted && !demo) {
        const result = await api<{ query: string }>("ai/search-assist", {
          code,
          q,
        });
        q = result.query;
        setQuery(q);
      }
      setSongs(
        demo
          ? demoSongs.filter((s) =>
              (s.title + " " + s.artist)
                .toLowerCase()
                .includes(q.toLowerCase()),
            )
          : await api<Song[]>(
              "music/search?" + new URLSearchParams({ code, q }),
            ),
      );
    } catch (e) {
      setError((e as Error).message);
      setSongs([]);
    } finally {
      setLoading(false);
    }
  }
  async function add(song: Song) {
    setAdding(song.videoId);
    setError("");
    try {
      if (demo) await new Promise((r) => setTimeout(r, 450));
      const v = await act("music/add", { videoId: song.videoId });
      if (!host && v.decision === "rejected") setRejected(String(v.reason));
      else if (!host && v.decision === "review_required") {
        const reason = v.reason ? String(v.reason) : "";
        notify(
          reason
            ? "Waiting for host approval: " + reason
            : "Waiting for host approval.",
        );
      } else {
        setAddedIds((prev) => new Set(prev).add(song.videoId));
        notify("Added to Playing Next.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding("");
    }
  }
  return (
    <section className="panel search-panel">
      <div className="section-title">
        <SearchIcon className="accent" size={18} />
        <h2>Find music</h2>
      </div>
      <form
        className="search-input"
        onSubmit={(e) => {
          e.preventDefault();
          void find();
        }}
      >
        <input
          type="search"
          aria-label="Search songs, artists or albums"
          placeholder="Search songs, artists or albums"
          maxLength={150}
          value={query}
          onChange={(e) => {
            const val = e.target.value;
            setQuery(val);
            if (!val.trim()) {
              setSearched(false);
              setSongs([]);
              setError("");
            }
          }}
        />
        <button
          disabled={loading || query.trim().length < 2}
          aria-label="Search music"
        >
          <SearchIcon size={17} />
        </button>
      </form>
      {loading && (
        <div className="skeleton" role="status">
          Searching…
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!loading && searched && !songs.length && !error && (
        <div className="empty">
          <Disc3 size={22} />
          <p>No matching tracks.</p>
          {!demo && (
            <button className="text-button" onClick={() => find(true)}>
              <Sparkles size={15} />
              Try AI search assist
            </button>
          )}
        </div>
      )}
      <AnimatePresence>
        {!!adding && (
          <motion.p
            role="status"
            className="checking"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
          >
            <Sparkles size={14} className="sparkle-pulse" />
            <span>
              {host || !aiFilter
                ? "Adding to Playing Next…"
                : "Checking occasion suitability…"}
            </span>
          </motion.p>
        )}
      </AnimatePresence>
      {!searched || !query.trim() ? (
        <Discovery
          room={room}
          demo={demo}
          host={host}
          act={act}
          notify={notify}
          addingId={adding}
          addedIds={addedIds}
          onAddSong={add}
        />
      ) : (
        <div className="track-list">
          {songs.map((s, idx) => {
            const isAdded = addedIds.has(s.videoId);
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
                  delay: Math.min(idx * 0.03, 0.2),
                }}
              >
                <img src={s.art} alt="" loading="lazy" />
                <div className="track-text">
                  <strong>{s.title}</strong>
                  <small>{s.artist}</small>
                </div>
                <small>{formatTime(s.duration)}</small>
                <motion.button
                  whileTap={{ scale: 0.88 }}
                  className={"icon-button" + (isAdded ? " added-check" : "")}
                  aria-label={"Add " + s.title}
                  disabled={!!adding}
                  onClick={() => add(s)}
                >
                  {adding === s.videoId ? (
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
      )}
      {rejected && (
        <Dialog
          title="This song doesn’t match the occasion."
          onClose={() => setRejected("")}
        >
          <p>{rejected}</p>
          <button className="primary block" onClick={() => setRejected("")}>
            Got it
          </button>
        </Dialog>
      )}
    </section>
  );
}
