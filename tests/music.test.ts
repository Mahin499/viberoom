import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canonicalTitle,
  criteria,
  decide,
  defaults,
  evaluationSchema,
  isDuplicateSong,
  settingsSchema,
  sortQueue,
  type Evaluation,
} from "../lib/model";
import { demoAction, newDemo, demoNext, demoSongs } from "../lib/demo";
import { rank } from "../lib/server/youtube";
import { evaluate } from "../lib/server/groq";
import { playlistCatalog, prioritizePlaylists } from "../lib/playlists";
import {
  clearMediaSession,
  syncMediaSession,
} from "../lib/mediaSession";
import type { DB } from "../lib/server/db";
const assessment: Evaluation = {
  decision: "approved",
  confidence: "high",
  suitability_score: 80,
  explicit_content: "no",
  reason: "Occasion match",
  genre: "Pop",
  mood: "Upbeat",
};
test("thresholds, uncertainty and independent explicit content restrictions", () => {
  assert.equal(decide(assessment, defaults), "approved");
  assert.equal(decide(assessment, { ...defaults, mode: "Strict" }), "rejected");
  assert.equal(
    decide({ ...assessment, confidence: "low" }, defaults),
    "review_required",
  );
  assert.equal(
    decide({ ...assessment, explicit_content: "yes" }, defaults),
    "rejected",
  );
  assert.equal(
    evaluationSchema.safeParse({ ...assessment, suitability_score: 101 })
      .success,
    false,
  );
});
test("server validation includes custom occasion and normalized cache criteria", () => {
  const s = { ...defaults, hostName: "Host", occasion: "Custom Occasion" };
  assert.equal(settingsSchema.safeParse(s).success, false);
  assert.equal(
    settingsSchema.safeParse({ ...s, customOccasion: "Book club" }).success,
    true,
  );
  assert.deepEqual(
    criteria({ ...s, languages: ["English", "Hindi"] }),
    criteria({ ...s, languages: ["Hindi", "English"] }),
  );
});
test("guest source never inherits host bypass, Groq failure routes to review", async () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    gt: () => chain,
    maybeSingle: async () => ({ data: null }),
    delete: () => chain,
  };
  const db = {
    from: () => chain,
    rpc: async () => ({ data: true }),
  } as unknown as DB;
  const save = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  try {
    const r = await evaluate(
      db,
      demoSongs[0],
      { ...defaults, hostBypass: true },
      "Guest Queue",
    );
    assert.equal(r.decision, "review_required");
    assert.equal(r.evaluation, null);
    assert.equal(
      (
        await evaluate(
          db,
          demoSongs[0],
          { ...defaults, hostBypass: false },
          "Host Music",
        )
      ).decision,
      "approved",
    );
    assert.equal(
      (
        await evaluate(
          db,
          demoSongs[0],
          { ...defaults, hostBypass: true },
          "Host Music",
        )
      ).decision,
      "approved",
    );
  } finally {
    if (save) process.env.GROQ_API_KEY = save;
  }
});
test("music search prioritizes Topic releases and filters unrelated results", () => {
  const s = demoSongs[0];
  assert.ok(
    rank({ ...s, artist: "Artist - Topic" }, "Song") >
      rank({ ...s, title: "Official music video" }, "Song"),
  );
  assert.ok(rank({ ...s, title: "Song Reaction" }, "Song") < 0);
});
test("stable queues, simulated requests, manual review and occasion fallback", () => {
  let r = newDemo();
  const seed = r.queue[0];
  assert.equal(
    sortQueue([
      { ...seed, id: "b" },
      { ...seed, id: "a" },
    ])[0].id,
    "a",
  );
  const added = demoAction(r, "music/add", { videoId: demoSongs[4].videoId });
  assert.equal(added.result.decision, "approved");
  r = added.room;
  assert.throws(
    () => demoAction(r, "music/add", { videoId: demoSongs[4].videoId }),
    /already/,
  );
  const h = r.history.find((h) => h.decision === "review_required")!;
  r = demoAction(r, "moderation/approve", { id: h.id }).room;
  assert.ok(r.queue.some((i) => i.song.videoId === h.song.videoId));
  r = demoNext({
    ...r,
    queue: [],
    settings: { ...r.settings, occasion: "Road Trip", aiDj: false },
  });
  assert.equal(r.current?.source, "Occasion Playlist");
  assert.equal(r.current?.song.title, "Pacific Coast");
});
test("playlist catalog covers all categories and prioritizes room occasion & languages", () => {
  assert.ok(playlistCatalog.length >= 43);
  const wedding = prioritizePlaylists({
    ...defaults,
    occasion: "Marriage / Wedding",
    languages: ["Malayalam"],
  });
  assert.ok(
    wedding
      .slice(0, 5)
      .some((p) => p.title === "Wedding Celebration" || p.title === "Wedding Romantic Songs"),
  );
  assert.ok(
    wedding.slice(0, 6).some((p) => p.title.startsWith("Malayalam")),
  );
});
test("canonical song identity detects official audio, music video, live, lyric and remastered versions", () => {
  const base = {
    videoId: "vid00000001",
    title: "Shape of You — Official Music Video",
    artist: "Ed Sheeran",
  };
  for (const variant of [
    {
      videoId: "vid00000002",
      title: "Ed Sheeran - Shape of You (Official Audio)",
      artist: "Ed Sheeran - Topic",
    },
    {
      videoId: "vid00000003",
      title: "Shape of You (Lyrics)",
      artist: "Lyric Hub",
    },
    {
      videoId: "vid00000004",
      title: "Shape of You — Live at Wembley",
      artist: "Concert Archive",
    },
    {
      videoId: "vid00000005",
      title: "Shape of You [Remastered 2024]",
      artist: "Ed Sheeran",
    },
  ]) {
    assert.equal(isDuplicateSong(variant, base), true);
  }
  assert.equal(
    canonicalTitle("Ed Sheeran - Shape of You (Official Audio)", "Ed Sheeran"),
    "shape of you",
  );
  assert.equal(
    isDuplicateSong(
      { videoId: "vid00000006", title: "Blinding Lights", artist: "The Weeknd" },
      base,
    ),
    false,
  );
});
test("Media Session syncs metadata, clamped position, and Play/Pause/Next handlers", () => {
  const handlers = new Map<string, (() => void) | null>();
  const posCalls: Record<string, number>[] = [];
  const fakeSession = {
    metadata: null as unknown,
    playbackState: "none",
    setActionHandler(action: string, fn: (() => void) | null) {
      handlers.set(action, fn);
    },
    setPositionState(state: Record<string, number>) {
      posCalls.push(state);
    },
  };
  const origNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { mediaSession: fakeSession },
  });
  let nextCount = 0;
  try {
    syncMediaSession({
      enabled: true,
      song: demoSongs[0],
      album: "House Party",
      playing: true,
      position: 45,
      duration: 32,
      onPlay: () => {},
      onPause: () => {},
      onNext: () => {
        nextCount++;
      },
    });
    assert.equal(fakeSession.playbackState, "playing");
    assert.equal(posCalls[0].position, 32);
    handlers.get("nexttrack")?.();
    assert.equal(nextCount, 1);
    clearMediaSession();
    assert.equal(fakeSession.playbackState, "none");
    assert.equal(handlers.get("nexttrack"), null);
  } finally {
    if (origNav) Object.defineProperty(globalThis, "navigator", origNav);
  }
});
