import {
  defaults,
  sortQueue,
  type Item,
  type Room,
  type Settings,
  type Song,
  type Review,
  type Decision,
  type Source,
} from "./model";
const art = (name: string) => "/art/" + name + ".jpg";
export const demoSongs: Song[] = [
  ["After Hours", "Studio Meridian", "social"],
  ["Pacific Coast", "Daylight Arcade", "travel"],
  ["Velvet Echo", "Sunday Stereo", "lifestyle"],
  ["City Lights", "Night Assembly", "college"],
  ["Golden Hour", "The Paper Suns", "celebration"],
  ["Lantern Waltz", "River Ensemble", "festival"],
  ["Unreleased Session", "Unknown Artist", "college"],
  ["Explicit Afterparty", "Night Assembly", "social"],
].map(([title, artist, image], i) => ({
  videoId: "sample-" + i,
  title,
  artist,
  art: art(image),
  duration: 32,
}));
const now = () => new Date().toISOString();
const item = (song: Song, votes = 0, source: Source = "Guest Queue"): Item => ({
  id: crypto.randomUUID(),
  song,
  votes,
  voted: false,
  addedAt: now(),
  source,
});
const review = (s: Song, decision: Decision, reason: string): Review => ({
  id: crypto.randomUUID(),
  song: s,
  decision,
  reason,
  score:
    decision === "review_required" ? null : decision === "approved" ? 88 : 23,
  confidence: decision === "review_required" ? "low" : "high",
  time: now(),
  manual: false,
});
export function newDemo(): Room {
  return {
    id: "demo",
    code: "VIBE24",
    role: "host",
    status: "open",
    settings: { ...defaults, hostName: "Demo host", languages: ["English"] },
    version: 1,
    current: {
      id: crypto.randomUUID(),
      song: demoSongs[0],
      source: "AI DJ",
      startedAt: now(),
      position: 0,
      playing: false,
    },
    queue: [
      item(demoSongs[1], 3),
      item(demoSongs[2], 2),
      item(demoSongs[3], 1),
    ],
    skipVotes: 1,
    skipVoted: false,
    guests: 3,
    hostOnline: true,
    history: [
      review(
        demoSongs[6],
        "review_required",
        "This simulated request has too little artist information.",
      ),
      review(
        demoSongs[7],
        "rejected",
        "The simulated track conflicts with the explicit content filter.",
      ),
    ],
    recent: [demoSongs[0].videoId],
    preparedNext: {
      song: demoSongs[4],
      source: "AI DJ",
      reason: "Matched to House Party",
    },
    bufferCount: 4,
    playedHistory: [
      {
        videoId: demoSongs[0].videoId,
        title: demoSongs[0].title,
        artist: demoSongs[0].artist,
        source: "AI DJ",
        result: "playing",
        playedAt: now(),
      },
    ],
  };
}
function pickNextDemoSong(
  r: Room,
  avoidIds: Set<string>,
): { song: Song; source: Source } {
  const index = /Trip|Drive/.test(r.settings.occasion)
    ? 1
    : /Chill|Study|Meditation/.test(r.settings.occasion)
      ? 2
      : /Fest|College/.test(r.settings.occasion)
        ? 3
        : 4;
  for (let offset = 0; offset < 6; offset++) {
    const candidate = demoSongs[(index + offset) % 6];
    if (!avoidIds.has(candidate.videoId)) {
      return {
        song: candidate,
        source: r.settings.aiDj ? "AI DJ" : "Occasion Playlist",
      };
    }
  }
  const fallback =
    demoSongs
      .slice(0, 6)
      .find((s) => s.videoId !== r.current?.song.videoId) || demoSongs[0];
  return {
    song: fallback,
    source: r.settings.aiDj ? "AI DJ" : "Occasion Playlist",
  };
}
export function demoNext(r: Room): Room {
  const [next, ...rest] = sortQueue(r.queue);
  const avoid = new Set([
    ...(r.current ? [r.current.song.videoId] : []),
    ...r.recent,
    ...rest.map((q) => q.song.videoId),
  ]);
  const chosen = next
    ? { song: next.song, source: next.source }
    : r.preparedNext &&
        !avoid.has(r.preparedNext.song.videoId) &&
        (r.settings.aiDj || r.preparedNext.source === "Occasion Playlist") &&
        (!r.preparedNext.reason ||
          r.preparedNext.reason.includes(
            r.settings.customOccasion || r.settings.occasion,
          ))
      ? { song: r.preparedNext.song, source: r.preparedNext.source }
      : pickNextDemoSong(r, avoid);
  const nextAvoid = new Set([...avoid, chosen.song.videoId]);
  const upcoming = pickNextDemoSong(r, nextAvoid);
  return {
    ...r,
    current: {
      id: crypto.randomUUID(),
      song: chosen.song,
      source: chosen.source,
      position: 0,
      playing: true,
      startedAt: now(),
    },
    preparedNext: {
      song: upcoming.song,
      source: upcoming.source,
      reason: "Matched to " + (r.settings.customOccasion || r.settings.occasion),
    },
    queue: rest,
    skipVotes: 0,
    skipVoted: false,
    recent: [chosen.song.videoId, ...r.recent].slice(0, 16),
    playedHistory: [
      {
        videoId: chosen.song.videoId,
        title: chosen.song.title,
        artist: chosen.song.artist,
        source: chosen.source,
        result: "playing" as const,
        playedAt: now(),
      },
      ...(r.playedHistory || []),
    ].slice(0, 50),
  };
}
export function demoAction(
  r: Room,
  route: string,
  p: Record<string, unknown>,
): { room: Room; result: Record<string, unknown> } {
  let room = { ...r };
  let result: Record<string, unknown> = {};
  if (r.status === "closed") throw Error("This room has ended.");
  switch (route) {
    case "rooms/settings":
      room.settings = p.settings as Settings;
      room.version++;
      room.preparedNext = null;
      break;
    case "rooms/close":
      room.status = "closed";
      break;
    case "music/remove":
      room.queue = r.queue.filter((i) => i.id !== p.id);
      break;
    case "votes/song":
      room.queue = sortQueue(
        r.queue.map((i) => {
          if (i.id !== p.id) return i;
          if (i.voted) throw Error("Vote already submitted.");
          return { ...i, voted: true, votes: i.votes + 1 };
        }),
      );
      break;
    case "votes/skip":
      if (p.expected !== r.current?.id) break;
      if (r.skipVoted) throw Error("Vote already submitted.");
      room.skipVotes++;
      room.skipVoted = true;
      if (room.skipVotes >= r.settings.skipThreshold) room = demoNext(room);
      break;
    case "playback/sync":
      if (room.current && room.current.id === p.expected)
        room.current = {
          ...room.current,
          position: Number(p.position),
          playing: !!p.playing,
        };
      break;
    case "playback/admin-skip":
    case "playback/ended":
    case "playback/error":
      if (p.expected === room.current?.id) room = demoNext(room);
      break;
    case "music/add": {
      const song = demoSongs.find((s) => s.videoId === p.videoId);
      if (!song) throw Error("Sample track unavailable.");
      if (
        r.current?.song.videoId === song.videoId ||
        r.queue.some((i) => i.song.videoId === song.videoId) ||
        r.history.some(
          (h) =>
            h.song.videoId === song.videoId && h.decision === "review_required",
        )
      )
        throw Error(
          "This song is already playing, queued, or awaiting review.",
        );
      const decision =
        !r.settings.aiFilter || r.role === "host"
          ? "approved"
          : song === demoSongs[7] && r.settings.explicitFilter
            ? "rejected"
            : song === demoSongs[6]
              ? "review_required"
              : "approved";
      const m = review(
        song,
        decision,
        decision === "approved"
          ? "Sample track suits this occasion."
          : decision === "rejected"
            ? "The simulated track conflicts with the explicit content filter."
            : "There is insufficient artist information.",
      );
      room.history = [m, ...r.history];
      if (decision === "approved")
        room.queue = sortQueue([
          ...r.queue,
          item(song, 0, r.role === "host" ? "Host Music" : "Guest Queue"),
        ]);
      result = { decision, reason: m.reason };
      break;
    }
    case "moderation/approve":
    case "moderation/reject": {
      const h = r.history.find((x) => x.id === p.id);
      if (!h) throw Error("Request unavailable.");
      const approve = route.endsWith("approve");
      if (approve && h.decision === "rejected" && !r.settings.adminOverride)
        throw Error("Enable administrator override first.");
      if (approve && !r.queue.some((q) => q.song.videoId === h.song.videoId))
        room.queue = sortQueue([...r.queue, item(h.song)]);
      room.history = r.history.map((x) =>
        x.id === h.id
          ? {
              ...h,
              decision: approve ? "approved" : "rejected",
              manual: approve,
            }
          : x,
      );
      break;
    }
  }
  return { room, result };
}
export function tickDemo(r: Room, n: number): Room {
  if (r.status === "closed") return r;
  const room = {
    ...r,
    guests: 3 + (n % 4),
    queue: sortQueue(
      r.queue.map((q, i) =>
        i === r.queue.length - 1 ? { ...q, votes: q.votes + 2 } : q,
      ),
    ),
  };
  if (n % 2 === 0 && r.current?.playing) {
    room.skipVotes++;
    if (room.skipVotes >= r.settings.skipThreshold) return demoNext(room);
  }
  return room;
}
