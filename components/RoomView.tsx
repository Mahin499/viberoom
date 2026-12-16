"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUp,
  AudioLines,
  Check,
  ChevronRight,
  Copy,
  Disc3,
  Headphones,
  Link2,
  ListMusic,
  LoaderCircle,
  LogOut,
  Maximize2,
  Music2,
  Radio,
  Search as SearchIcon,
  Settings2,
  Share2,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Brand, Dialog, Footer, Appearance, LiveBars } from "./Controls";
import { Search } from "./Search";
import { SettingsPanel } from "./Settings";
import { Player, type AiDjStatus } from "./Player";
import { useRoom, type Action } from "@/hooks/useRoom";
import { invite, type Room } from "@/lib/model";
function Queue({ r, host, run }: { r: Room; host: boolean; run: Action }) {
  return (
    <section className="panel queue">
      <div className="title-row">
        <div className="section-title">
          <ListMusic size={19} className="accent" />
          <h2>Playing next</h2>
        </div>
        <small>{r.queue.length} tracks</small>
      </div>
      <AnimatePresence initial={false}>
        {r.queue.map((q, i) => (
          <motion.div
            layout
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: -16, scale: 0.97 }}
            transition={{ type: "spring", damping: 30, stiffness: 360 }}
            className="track"
            key={q.id}
          >
            <span className="position">{i + 1}</span>
            <img src={q.song.art} alt="" />
            <div className="track-text">
              <strong>{q.song.title}</strong>
              <small>{q.song.artist}</small>
            </div>
            <motion.button
              whileTap={{ scale: 0.88 }}
              className={"vote " + (q.voted ? "voted" : "")}
              disabled={q.voted}
              aria-label={"Upvote " + q.song.title}
              onClick={() => run("votes/song", { id: q.id })}
            >
              <ArrowUp size={14} />
              <motion.span
                key={q.votes}
                initial={{ y: -5, opacity: 0.5, scale: 1.15 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                transition={{ type: "spring", stiffness: 450, damping: 24 }}
              >
                {q.votes}
              </motion.span>
            </motion.button>
            {host && (
              <motion.button
                whileTap={{ scale: 0.86 }}
                className="remove"
                aria-label={"Remove " + q.song.title}
                onClick={() => run("music/remove", { id: q.id })}
              >
                <Trash2 size={14} />
              </motion.button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
      {!r.queue.length && (
        <div className="empty">
          <Music2 />
          <p>The queue is open. Add the first song.</p>
        </div>
      )}
    </section>
  );
}
function PendingApprovals({
  r,
  act,
  notify,
}: {
  r: Room;
  act: Action;
  notify: (s: string) => void;
}) {
  const [busyId, setBusyId] = useState("");
  const pending = r.history.filter((h) => h.decision === "review_required");
  if (!pending.length) return null;
  return (
    <section className="panel pending-panel" aria-label="Pending approvals">
      <div className="title-row">
        <div className="section-title">
          <ShieldAlert size={18} className="accent" />
          <h2>Pending approvals</h2>
        </div>
        <span className="simulation">{pending.length} pending</span>
      </div>
      <div className="track-list">
        <AnimatePresence initial={false}>
          {pending.map((h) => (
            <motion.div
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ type: "spring", damping: 30, stiffness: 360 }}
              className="pending-item"
              key={h.id}
            >
              <div className="track">
                <img src={h.song.art} alt="" />
                <div className="track-text">
                  <strong>{h.song.title}</strong>
                  <small>{h.song.artist}</small>
                </div>
              </div>
              <p className="pending-reason">{h.reason}</p>
              <div className="pending-actions">
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  className="secondary"
                  disabled={busyId === h.id}
                  onClick={async () => {
                    setBusyId(h.id);
                    try {
                      await act("moderation/approve", { id: h.id });
                      notify("Added to Playing Next.");
                    } catch (e) {
                      notify((e as Error).message);
                    } finally {
                      setBusyId("");
                    }
                  }}
                >
                  <Check size={14} />
                  Approve
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  className="secondary"
                  disabled={busyId === h.id}
                  onClick={async () => {
                    setBusyId(h.id);
                    try {
                      await act("moderation/reject", { id: h.id });
                      notify("Request rejected.");
                    } catch (e) {
                      notify((e as Error).message);
                    } finally {
                      setBusyId("");
                    }
                  }}
                >
                  <X size={14} />
                  Reject
                </motion.button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </section>
  );
}
function AiUpNext({ r, aiStatus }: { r: Room; aiStatus?: AiDjStatus }) {
  if (r.queue.length > 0) return null;
  const failures = (r as Room & { failures?: number }).failures ?? 0;
  return (
    <section
      className="panel ai-up-next"
      aria-label="AI DJ Up Next"
    >
      <div className="title-row">
        <div className="section-title">
          <Sparkles size={17} className="accent" />
          <h3>✦ AI DJ — Up Next</h3>
        </div>
        {r.preparedNext && (
          <span className="source-tag">
            {aiStatus?.phase === "fallback"
              ? "Fallback ready"
              : "Ready to play next"}
          </span>
        )}
      </div>
      {r.preparedNext ? (
        <div className="track">
          <img src={r.preparedNext.song.art} alt="" />
          <div className="track-text">
            <strong>{r.preparedNext.song.title}</strong>
            <small>{r.preparedNext.song.artist}</small>
          </div>
        </div>
      ) : (
        <p className="hint">
          {failures >= 3
            ? "No automatic track available right now."
            : aiStatus?.message || "AI DJ is preparing the next song..."}
        </p>
      )}
    </section>
  );
}
function SkipVotes({
  r,
  guest,
  run,
}: {
  r: Room;
  guest: boolean;
  run: Action;
}) {
  return (
    <section className="panel votes-panel">
      <div className="title-row">
        <h3>Skip current song</h3>
        <small>
          {r.skipVotes} of {r.settings.skipThreshold} votes
        </small>
      </div>
      <progress
        value={r.skipVotes}
        max={r.settings.skipThreshold}
        aria-label="Skip votes"
      />
      {guest && (
        <motion.button
          whileTap={{ scale: 0.96 }}
          className="secondary block"
          disabled={!r.current || r.skipVoted}
          onClick={() => run("votes/skip", { expected: r.current?.id })}
        >
          {r.skipVoted ? (
            <motion.span
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 460, damping: 22 }}
              style={{ display: "inline-flex" }}
            >
              <Check size={16} />
            </motion.span>
          ) : (
            <SkipForward size={16} />
          )}{" "}
          {r.skipVoted ? "Vote submitted" : "Vote to skip"}
        </motion.button>
      )}
    </section>
  );
}
function Center({
  title,
  message,
  retry,
}: {
  title: string;
  message?: string;
  retry?: () => void;
}) {
  return (
    <main className="center-state">
      <Brand />
      <h1>{title}</h1>
      {message && <p>{message}</p>}
      {retry && (
        <button className="primary" onClick={retry}>
          Retry connection
        </button>
      )}
      <Link href="/" className="secondary">
        Back to room setup
      </Link>
    </main>
  );
}
function useArtwork(url: string | undefined, enabled: boolean) {
  const [colour, setColour] = useState("");
  useEffect(() => {
    let active = true;
    if (!url || !enabled) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!active) return;
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 12;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0, 12, 12);
        const data = ctx.getImageData(0, 0, 12, 12).data;
        let red = 0,
          g = 0,
          b = 0;
        for (let i = 0; i < data.length; i += 4) {
          red += data[i];
          g += data[i + 1];
          b += data[i + 2];
        }
        setColour(
          "rgb(" + [red, g, b].map((v) => Math.round(v / 144)).join(",") + ")",
        );
      } catch {}
    };
    img.onerror = () => {
      if (active) setColour("");
    };
    img.src = url;
    return () => {
      active = false;
    };
  }, [url, enabled]);
  return enabled && url ? colour : "";
}
export function RoomView({
  code,
  demo = false,
  guest = false,
}: {
  code: string;
  demo?: boolean;
  guest?: boolean;
}) {
  const {
    room: r,
    error,
    connected,
    owned,
    act,
    retry,
  } = useRoom(code, demo, guest);
  const router = useRouter();
  const [dialog, setDialog] = useState(""),
    [settingsSection, setSettingsSection] = useState("Room"),
    [aiStatus, setAiStatus] = useState<AiDjStatus>({
      phase: "idle",
      message: "",
    }),
    [tab, setTab] = useState("Now Playing"),
    [notice, setNotice] = useState(""),
    [adaptive, setAdaptiveState] = useState(
      () =>
        typeof window === "undefined" ||
        localStorage.getItem("vr-adaptive") !== "off",
    );
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const notify = useCallback((s: string) => {
    setNotice(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(""), 4500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const setAdaptive = (v: boolean) => {
    localStorage.setItem("vr-adaptive", v ? "on" : "off");
    setAdaptiveState(v);
  };
  const colour = useArtwork(r?.current?.song.art, adaptive);
  const host = r?.role === "host" && !guest;
  const pendingReview = r?.history.some(
    (m) => m.reason === "Room criteria changed. Awaiting a fresh evaluation.",
  );
  useEffect(() => {
    if (!host || demo || !pendingReview) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        await act("rooms/recheck");
      } catch {}
      if (active) timer = setTimeout(check, 12000);
    }
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [act, demo, host, pendingReview]);
  const prevReviews = useRef<Map<string, boolean>>(new Map());
  const prevPendingIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!r) return;
    if (host) {
      const currentPending = r.history
        .filter((h) => h.decision === "review_required")
        .map((h) => h.id);
      if (
        prevPendingIds.current !== null &&
        currentPending.some((id) => !prevPendingIds.current!.has(id))
      ) {
        notify("Guest song request waiting for approval.");
      }
      prevPendingIds.current = new Set(currentPending);
      return;
    }
    const prev = prevReviews.current;
    for (const h of r.history)
      if (h.manual && prev.get(h.id) === false)
        notify("Host approval received for " + h.song.title + ".");
    prevReviews.current = new Map(r.history.map((h) => [h.id, h.manual]));
  }, [r, host, notify]);
  const run: Action = async (path, data) => {
    try {
      const v = await act(path, data);
      if (path.startsWith("votes/")) notify("Vote submitted.");
      return v;
    } catch (e) {
      notify((e as Error).message);
      return {};
    }
  };
  if (!r)
    return error ? (
      <Center title="Couldn’t open the room" message={error} retry={retry} />
    ) : (
      <main className="center-state">
        <LoaderCircle className="spin" />
        <p>Connecting to your room…</p>
      </main>
    );
  if (r.status === "closed")
    return (
      <Center
        title="This room has ended"
        message="The host closed the listening session."
      />
    );
  if (!guest && r.role !== "host")
    return (
      <Center
        title="Host access required"
        message="Open the guest invitation to control the queue."
      />
    );
  const url = demo ? location.origin + "/demo/guest" : invite(code);
  async function copy(text: string, msg: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(msg);
    } catch {
      setDialog("qr");
      notify("Select and copy the invitation link.");
    }
  }
  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Join my VibeRoom",
          text: "One Room. Everyone’s Music.",
          url,
        });
      } catch (e) {
        if ((e as Error).name !== "AbortError")
          await copy(url, "Invitation link copied.");
      }
    } else await copy(url, "Invitation link copied.");
  }
  return (
    <>
      <header className="site-header">
        <div className="topbar">
          <Brand />
          <div className="header-actions">
            {demo && <span className="simulation">Simulation mode</span>}
            <span className="live-status">
              <i className={connected ? "connected" : ""} />
              {connected ? (demo ? "Demo" : "Live") : "Reconnecting"}
            </span>
            {host ? (
              <button
                className="icon-button settings-trigger"
                aria-label="Room settings"
                onClick={() => {
                  setSettingsSection("Room");
                  setDialog("settings");
                }}
              >
                <Settings2 size={18} />
                {r.history.some((h) => h.decision === "review_required") && (
                  <span className="badge-dot" aria-hidden="true" />
                )}
              </button>
            ) : (
              <Appearance />
            )}
            <button
              className="icon-button"
              aria-label={host ? "End room" : "Leave room"}
              title={host ? "End room" : "Leave room"}
              onClick={() => setDialog("end")}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </header>
      <main
        className={"room-shell " + (host ? "host-room" : "guest-room")}
        style={{ "--art-color": colour || "var(--accent)" } as CSSProperties}
      >
        <div className="room-heading">
          <div>
            <div className="mini-label accent">
              <Radio size={13} />
              {host ? "HOST ROOM" : "GUEST ROOM"}
            </div>
            <h1>
              {r.settings.occasion === "Custom Occasion"
                ? r.settings.customOccasion
                : r.settings.occasion}
            </h1>
            <p>
              {host
                ? "Hosted by " + r.settings.hostName
                : "Room " + code + " · " + r.settings.hostName}{" "}
              · {r.guests} guests
            </p>
          </div>
          {demo && (
            <Link className="secondary" href={host ? "/demo/guest" : "/demo"}>
              {host ? "Guest view" : "Host view"}
              <ChevronRight size={14} />
            </Link>
          )}
        </div>
        {error && (
          <p role="status" className="error">
            {error}
          </p>
        )}
        {!r.hostOnline && !host && (
          <p className="hint">The host is disconnected. Votes are saved.</p>
        )}
        {host ? (
          <motion.div
            className="dashboard-grid"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 28 }}
          >
            <div className="stack">
              <Player
                r={r}
                act={act}
                owned={owned}
                demo={demo}
                notify={notify}
                onAiStatus={setAiStatus}
                onOpenSettings={(sec) => {
                  setSettingsSection(sec || "Room");
                  setDialog("settings");
                }}
              />
              <Search
                room={r}
                act={act}
                demo={demo}
                host={host}
                notify={notify}
              />
            </div>
            <aside className="stack">
              <section className="panel sharing">
                <div className="section-title">
                  <Users size={18} className="accent" />
                  <h2>Invite guests</h2>
                </div>
                <div className="share-info">
                  <motion.button
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.96 }}
                    className="qr"
                    aria-label="Enlarge room QR code"
                    onClick={() => setDialog("qr")}
                  >
                    <QRCodeSVG value={url} size={108} />
                    <Maximize2 size={13} />
                  </motion.button>
                  <div>
                    <small>Room code</small>
                    <strong className="room-code">{code}</strong>
                    <small>{r.guests} connected guests</small>
                  </div>
                </div>
                <div className="share-buttons">
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    onClick={() => copy(code, "Room code copied.")}
                  >
                    <Copy size={15} />
                    Copy code
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    onClick={() => copy(url, "Invitation link copied.")}
                  >
                    <Link2 size={15} />
                    Copy link
                  </motion.button>
                  <motion.button whileTap={{ scale: 0.94 }} onClick={share}>
                    <Share2 size={15} />
                    Share
                  </motion.button>
                </div>
              </section>
              <SkipVotes r={r} guest={false} run={run} />
              <PendingApprovals r={r} act={act} notify={notify} />
              <Queue r={r} host run={run} />
              <AiUpNext r={r} aiStatus={aiStatus} />
            </aside>
          </motion.div>
        ) : (
          <>
            <motion.div
              key={tab}
              className="stack"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 340, damping: 28 }}
            >
              {tab === "Now Playing" && (
                <>
                  <section className="panel guest-now">
                    {r.current ? (
                      <>
                        <div className="guest-art-wrap">
                          <motion.div
                            className="art-glow"
                            aria-hidden="true"
                            animate={
                              r.current.playing
                                ? {
                                    scale: [1, 1.08, 1],
                                    opacity: [0.45, 0.72, 0.45],
                                  }
                                : { scale: 1, opacity: 0.35 }
                            }
                            transition={
                              r.current.playing
                                ? {
                                    repeat: Infinity,
                                    duration: 4.5,
                                    ease: "easeInOut",
                                  }
                                : { duration: 0.4 }
                            }
                          />
                          <motion.img
                            key={r.current.song.videoId}
                            initial={{ opacity: 0, scale: 0.94 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{
                              type: "spring",
                              stiffness: 280,
                              damping: 26,
                            }}
                            src={r.current.song.art}
                            alt={"Artwork for " + r.current.song.title}
                          />
                        </div>
                        <span className="mini-label accent">
                          <AudioLines size={14} /> NOW PLAYING
                          {r.current.playing && <LiveBars active />}
                        </span>
                        <motion.div
                          key={r.current.id}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            type: "spring",
                            stiffness: 320,
                            damping: 28,
                          }}
                        >
                          <h2>{r.current.song.title}</h2>
                          <p>{r.current.song.artist}</p>
                          <span className="source-tag">
                            {r.current.source === "AI DJ"
                              ? "✦ AI DJ"
                              : r.current.source}
                          </span>
                        </motion.div>
                      </>
                    ) : (
                      <>
                        <motion.span
                          animate={{ rotate: 360 }}
                          transition={{
                            repeat: Infinity,
                            duration: 14,
                            ease: "linear",
                          }}
                          style={{ display: "inline-flex" }}
                        >
                          <Disc3 size={38} />
                        </motion.span>
                        <h2>Waiting for the first track</h2>
                      </>
                    )}
                  </section>
                  <SkipVotes r={r} guest run={run} />
                </>
              )}
              {tab === "Queue" && <Queue r={r} host={false} run={run} />}
              {tab === "Search" && (
                <Search
                  room={r}
                  act={act}
                  demo={demo}
                  host={false}
                  notify={notify}
                />
              )}
            </motion.div>
            <nav className="bottom-nav" aria-label="Guest navigation">
              {["Now Playing", "Queue", "Search"].map((v, i) => {
                const Icon = [Headphones, ListMusic, SearchIcon][i];
                return (
                  <motion.button
                    whileTap={{ scale: 0.92 }}
                    aria-current={v === tab ? "page" : undefined}
                    onClick={() => setTab(v)}
                    key={v}
                  >
                    {v === tab && (
                      <motion.span
                        className="nav-pill"
                        layoutId="guest-nav-pill"
                        transition={{
                          type: "spring",
                          stiffness: 400,
                          damping: 32,
                        }}
                      />
                    )}
                    <Icon size={18} />
                    <span>{v}</span>
                  </motion.button>
                );
              })}
            </nav>
          </>
        )}
      </main>
      <Footer />
      {dialog === "qr" && (
        <Dialog title="Join this room" onClose={() => setDialog("")}>
          <div className="presentation">
            <QRCodeSVG value={url} size={288} />
            <strong className="room-code">{code}</strong>
            <p>{url}</p>
          </div>
        </Dialog>
      )}
      {dialog === "settings" && host && (
        <SettingsPanel
          r={r}
          demo={demo}
          connected={connected}
          aiStatus={aiStatus}
          initialSection={settingsSection}
          act={act}
          notify={notify}
          close={() => setDialog("")}
          share={share}
          end={() => setDialog("end")}
          adaptive={adaptive}
          setAdaptive={setAdaptive}
        />
      )}
      {dialog === "end" && (
        <Dialog
          title={host ? "End this room?" : "Leave this room?"}
          onClose={() => setDialog("")}
        >
          <p>
            {host
              ? "Playback will stop for this room and guests will be notified."
              : "Your votes will stay in the room."}
          </p>
          <button
            className="primary block"
            onClick={async () => {
              try {
                if (host) await act("rooms/close");
                else if (!demo) await act("rooms/leave");
                router.push("/");
              } catch (e) {
                notify((e as Error).message);
              }
            }}
          >
            {host ? "End room" : "Leave room"}
          </button>
        </Dialog>
      )}
      <AnimatePresence>
        {notice && (
          <motion.div
            key={notice}
            role="status"
            className="status"
            initial={{ opacity: 0, y: 20, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ type: "spring", stiffness: 400, damping: 28 }}
          >
            <AudioLines size={16} className="accent" />
            <span>{notice}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
