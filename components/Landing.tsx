"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  ChevronRight,
  Grid2X2,
  Headphones,
  LoaderCircle,
  Radio,
  ScanLine,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { SiteHeader, Footer, RoleSwitch } from "./Controls";
import { SetupFields, OccasionPicker, PresetIcon } from "./Pickers";
import { defaults, presets, settingsSchema, type Settings } from "@/lib/model";
import { api } from "@/lib/client";
const Scanner = dynamic(() => import("./Scanner").then((m) => m.Scanner), {
  ssr: false,
});
export default function Landing() {
  const [role, roleTo] = useState<"host" | "guest">("host"),
    [s, setS] = useState<Settings>({ ...defaults }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [browse, setBrowse] = useState(false),
    [scan, setScan] = useState(false);
  const [digits, setDigits] = useState(["", "", "", "", "", ""]);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const router = useRouter();
  const change = (patch: Partial<Settings>) =>
    setS((v) => ({ ...v, ...patch }));
  async function enter(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      if (role === "host") {
        const parsed = settingsSchema.safeParse(s);
        if (!parsed.success) throw Error(parsed.error.issues[0].message);
        const { code } = await api<{ code: string }>("rooms/create", {
          settings: s,
        });
        router.push("/host/" + code);
      } else {
        const code = digits.join("");
        if (code.length !== 6)
          throw Error("Enter all six characters of the room code.");
        await api("rooms/join", { code });
        router.push("/guest/" + code);
      }
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  function insert(index: number, value: string) {
    const str = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const next = [...digits];
    if (str) {
      [...str.slice(0, 6 - index)].forEach((v, i) => (next[index + i] = v));
      inputs.current[Math.min(5, index + str.length)]?.focus();
    } else next[index] = "";
    setDigits(next);
  }
  const scanned = useCallback(
    (code: string) => {
      setScan(false);
      router.push("/join/" + code);
    },
    [router],
  );
  return (
    <>
      <SiteHeader />
      <main className="landing">
        <section className="hero">
          <div className="hero-photo" />
          <div className="hero-shade" />
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="signal">
                <i />
                <i />
                <i />
                <i />
              </span>
              COLLABORATIVE LISTENING
            </div>
            <h1>
              One Room.
              <br />
              <em>Everyone’s Music.</em>
            </h1>
            <p>One speaker, a shared queue, and a say in what plays next.</p>
          </div>
        </section>
        <div className="landing-grid">
          <section className="panel setup">
            <div className="section-title">
              <span className="section-icon">
                <SlidersHorizontal size={18} />
              </span>
              <h2>Room setup</h2>
            </div>
            <RoleSwitch
              role={role}
              setRole={(r) => {
                roleTo(r);
                setError("");
              }}
            />
            <AnimatePresence initial={false} mode="wait">
              <motion.form
                key={role}
                initial={{ opacity: 0, y: 4 }}
                exit={{ opacity: 0 }}
                animate={{ opacity: 1, y: 0 }}
                onSubmit={enter}
              >
                {role === "host" ? (
                  <SetupFields s={s} change={change} />
                ) : (
                  <div className="join-form">
                    <h3>Join a listening room</h3>
                    <p>Enter the six-character code from your host.</p>
                    <div className="code-inputs">
                      {digits.map((d, i) => (
                        <input
                          key={i}
                          ref={(el) => {
                            inputs.current[i] = el;
                          }}
                          aria-label={"Room code character " + (i + 1)}
                          value={d}
                          autoComplete="off"
                          autoCapitalize="characters"
                          onFocus={(e) => e.target.select()}
                          onPaste={(e) => {
                            e.preventDefault();
                            insert(i, e.clipboardData.getData("text"));
                          }}
                          onChange={(e) =>
                            insert(
                              i,
                              e.target.value.slice(
                                d &&
                                  e.target.value.startsWith(d) &&
                                  e.target.value.length > 1
                                  ? 1
                                  : 0,
                              ),
                            )
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Backspace" && !d && i)
                              inputs.current[i - 1]?.focus();
                          }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      className="secondary block"
                      onClick={() => setScan(true)}
                    >
                      <ScanLine size={17} />
                      Scan QR code
                    </button>
                  </div>
                )}
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <button className="primary block" disabled={busy}>
                  {busy ? (
                    <LoaderCircle className="spin" size={17} />
                  ) : role === "host" ? (
                    <Radio size={18} />
                  ) : (
                    <Users size={18} />
                  )}{" "}
                  {role === "host" ? "Enter room" : "Join room"}
                </button>
              </motion.form>
            </AnimatePresence>
          </section>
          <section className="presets">
            <div className="presets-head">
              <div className="section-title">
                <Grid2X2 size={17} className="accent" />
                <h2>Occasion presets</h2>
              </div>
              <button className="text-button" onClick={() => setBrowse(true)}>
                View all <ChevronRight size={14} />
              </button>
            </div>
            <div className="preset-grid">
              {presets.map((p) => (
                <button
                  key={p.name}
                  className={
                    "preset " + (s.occasion === p.name ? "selected" : "")
                  }
                  aria-pressed={s.occasion === p.name}
                  onClick={() => {
                    change({ occasion: p.name });
                    roleTo("host");
                  }}
                >
                  <img src={"/art/" + p.image + ".jpg"} alt="" />
                  <span className="preset-scrim" />
                  <span className="preset-glyph">
                    <PresetIcon name={p.icon} />
                  </span>
                  {p.name === s.occasion && (
                    <span className="preset-check">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                  <span className="preset-copy">
                    <strong>{p.name}</strong>
                    <small>{p.category}</small>
                  </span>
                </button>
              ))}
            </div>
            <Link href="/demo" className="demo-card">
              <span className="tile-icon">
                <Headphones size={20} />
              </span>
              <span>
                <strong>Take a spin</strong>
                <small>Explore a simulated room.</small>
              </span>
              <ChevronRight size={17} className="push" />
            </Link>
          </section>
        </div>
      </main>
      <Footer />
      {browse && (
        <OccasionPicker
          value={s.occasion}
          onSelect={(occasion) => {
            change({ occasion });
            roleTo("host");
          }}
          onClose={() => setBrowse(false)}
        />
      )}
      {scan && <Scanner found={scanned} close={() => setScan(false)} />}
    </>
  );
}
