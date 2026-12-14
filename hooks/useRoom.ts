"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Room } from "@/lib/model";
import { api, supabase } from "@/lib/client";
import { demoAction, newDemo, tickDemo } from "@/lib/demo";
export type Action = (
  path: string,
  data?: Record<string, unknown>,
) => Promise<Record<string, unknown>>;
const demoKey = "vr-simulation-v1";
function loadDemo(): Room {
  try {
    const r = JSON.parse(localStorage.getItem(demoKey) || "null");
    if (r?.code === "VIBE24" && r.status === "open") return r;
  } catch {}
  return newDemo();
}
export function useRoom(code: string, demo: boolean, guest: boolean) {
  const [room, setRoom] = useState<Room | null>(null),
    [error, setError] = useState(""),
    [connected, setConnected] = useState(false),
    [owned, setOwned] = useState(false),
    [retry, setRetry] = useState(0);
  const [online, setOnline] = useState<string[] | null>(null);
  const controller = useRef(""),
    state = useRef<Room | null>(null),
    leaseExpires = useRef(0);
  const latestRead = useRef(0);
  const publish = useCallback((r: Room) => {
    state.current = r;
    setRoom(r);
  }, []);
  const refresh = useCallback(async () => {
    const seq = ++latestRead.current;
    const r = await api<Room>("rooms/" + code);
    if (seq === latestRead.current) {
      publish(r);
      setError("");
    }
    return r;
  }, [code, publish]);
  const persist = useCallback(
    (r: Room) => {
      localStorage.setItem(demoKey, JSON.stringify({ ...r, role: "host" }));
      publish({ ...r, role: guest ? "guest" : "host" });
    },
    [publish, guest],
  );
  useEffect(() => {
    if (!controller.current) controller.current = crypto.randomUUID();
    let active = true;
    let t: ReturnType<typeof setInterval> | undefined;
    let chan: ReturnType<ReturnType<typeof supabase>["channel"]> | undefined;
    if (demo) {
      const r = loadDemo();
      queueMicrotask(() => {
        if (active) {
          persist(r);
          setConnected(true);
          setOwned(!guest);
        }
      });
      let n = 0;
      const storage = (e: StorageEvent) => {
        if (e.key === demoKey && e.newValue) {
          const next = JSON.parse(e.newValue);
          publish({ ...next, role: guest ? "guest" : "host" });
        }
      };
      window.addEventListener("storage", storage);
      if (!guest)
        t = setInterval(() => {
          if (state.current) persist(tickDemo(state.current, ++n));
        }, 10000);
      return () => {
        active = false;
        clearInterval(t);
        window.removeEventListener("storage", storage);
      };
    }
    let presence:
      | ReturnType<ReturnType<typeof supabase>["channel"]>
      | undefined;
    async function start() {
      try {
        const initial = await refresh();
        if (!active || initial.status === "closed") return;
        const client = supabase();
        if (initial.participantId) {
          presence = client
            .channel("vr:" + initial.id, {
              config: {
                private: true,
                presence: { key: initial.participantId },
              },
            })
            .on("presence", { event: "sync" }, () => {
              if (active && presence)
                setOnline(Object.keys(presence.presenceState()));
            })
            .subscribe((s) => {
              if (!active) return;
              if (s === "SUBSCRIBED") void presence?.track({ online: true });
              else setOnline(null);
            });
        }
        chan = client
          .channel("room-" + initial.id)
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "room_signals",
              filter: "room_id=eq." + initial.id,
            },
            () => {
              if (active) void refresh().catch(() => setConnected(false));
            },
          )
          .subscribe((status) => {
            if (!active) return;
            setConnected(status === "SUBSCRIBED");
            if (status === "SUBSCRIBED")
              void refresh().catch(() => setConnected(false));
          });
        let counter = 0,
          running = false;
        async function pulse() {
          if (running || !active) return;
          running = true;
          try {
            if (!guest && initial.role === "host") {
              const started = Date.now();
              const l = await api<{ owned: boolean }>("playback/lease", {
                code,
                controller: controller.current,
              });
              if (active) {
                leaseExpires.current = l.owned ? started + 19500 : 0;
                setOwned(l.owned);
              }
            }
            if (counter++ % 2 === 0) {
              await api("rooms/heartbeat", { code });
              if (active) await refresh();
            }
          } catch (e) {
            if (active) {
              setOwned(false);
              setConnected(false);
              setError((e as Error).message);
              void refresh().catch(() => {});
            }
          } finally {
            running = false;
          }
        }
        void pulse();
        t = setInterval(pulse, 7000);
        const onForeground = () => {
          if (active && document.visibilityState === "visible") {
            void pulse();
            void refresh().catch(() => {});
          }
        };
        document.addEventListener("visibilitychange", onForeground);
        window.addEventListener("focus", onForeground);
        return () => {
          document.removeEventListener("visibilitychange", onForeground);
          window.removeEventListener("focus", onForeground);
        };
      } catch (e) {
        if (active) setError((e as Error).message);
      }
    }
    let cleanupListeners: (() => void) | undefined;
    void start().then((fn) => {
      cleanupListeners = fn;
    });
    return () => {
      active = false;
      clearInterval(t);
      cleanupListeners?.();
      if (chan) void supabase().removeChannel(chan);
      if (presence) void supabase().removeChannel(presence);
      if (!guest && leaseExpires.current > Date.now())
        void api("playback/release", {
          code,
          controller: controller.current,
        }).catch(() => {});
    };
  }, [code, demo, guest, persist, publish, refresh, retry]);
  useEffect(() => {
    if (!owned || demo) return;
    const id = setInterval(() => {
      if (!document.hidden && Date.now() >= leaseExpires.current)
        setOwned(false);
    }, 500);
    return () => clearInterval(id);
  }, [owned, demo]);
  const act: Action = useCallback(
    async (path, data = {}) => {
      if (demo) {
        if (!state.current) throw Error("Room is loading.");
        const next = demoAction(state.current, path, data);
        persist(next.room);
        return next.result;
      }
      const res = await api<Record<string, unknown>>(path, {
        ...data,
        code,
        controller: controller.current,
      });
      if (path !== "rooms/leave" && path !== "playback/sync") await refresh();
      return res;
    },
    [code, demo, persist, refresh],
  );
  const visible =
    room?.membership && online
      ? {
          ...room,
          guests: room.membership.filter(
            (m) => m.role === "guest" && online.includes(m.id),
          ).length,
          hostOnline: room.membership.some(
            (m) => m.role === "host" && online.includes(m.id),
          ),
        }
      : room;
  return {
    room: visible,
    error,
    connected,
    owned,
    act,
    retry: () => setRetry((v) => v + 1),
  };
}
