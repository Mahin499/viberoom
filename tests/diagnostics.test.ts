import { afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { checkGroqHealth } from "../lib/server/groq";
import { checkYouTubeHealth, resolvePlaylist } from "../lib/server/youtube";
import { playlistCatalog, prioritizePlaylists } from "../lib/playlists";
import { prepare, promoteCachedFallback, systemStatus } from "../lib/server/room";
import { loadPlaybackMode } from "../lib/mediaSession";
import { defaults, type Room } from "../lib/model";
import type { DB } from "../lib/server/db";

const actorId = "22222222-2222-4222-8222-222222222222";
const mockRoom: Room = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "TEST77",
  role: "host",
  status: "open",
  version: 1,
  hostOnline: true,
  guests: 1,
  settings: {
    ...defaults,
    hostName: "Host",
    occasion: "Marriage / Wedding",
    languages: ["Malayalam", "English"],
    aiDj: true,
  },
  current: null,
  queue: [],
  skipVotes: 0,
  skipVoted: false,
  history: [],
  recent: [],
  preparedNext: null,
  bufferCount: 0,
  playedHistory: [],
};

function memoryDb(options: { missingV3?: boolean } = {}) {
  const cache = new Map<string, unknown>();
  const rpcs: { name: string; args: Record<string, unknown> }[] = [];
  const builder = (table: string) => {
    let eqId = "";
    const state = {
      select() {
        return q;
      },
      eq(col: string, val: string) {
        if (col === "id") eqId = val;
        return q;
      },
      in() {
        return q;
      },
      gt() {
        return q;
      },
      limit() {
        return q;
      },
      async maybeSingle() {
        if (table === "search_cache") {
          const hit = cache.get(eqId);
          return hit ? { data: { search_results: hit }, error: null } : { data: null, error: null };
        }
        if (table === "ai_fallback_buffer" && options.missingV3) {
          return { data: null, error: { code: "PGRST205", message: "Could not find table" } };
        }
        return { data: { id: mockRoom.id }, error: null };
      },
      async upsert(row: { id: string; search_results: unknown }) {
        if (table === "search_cache") cache.set(row.id, row.search_results);
        return { data: row, error: null };
      },
      delete() {
        return q;
      },
      then(resolve: (v: { data: unknown; error: unknown }) => void) {
        if (table === "ai_fallback_buffer" && options.missingV3) {
          resolve({ data: null, error: { code: "PGRST205", message: "Could not find table" } });
        } else {
          resolve({ data: [], error: null });
        }
      },
    };
    const q = state;
    return state;
  };
  const db = {
    from: (t: string) => builder(t),
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcs.push({ name, args });
      if (name === "vr_lock") return { data: true, error: null };
      if (
        name === "vr_command" &&
        args.op === "buffer" &&
        options.missingV3
      ) {
        return {
          data: null,
          error: { code: "P0001", message: "Unknown room action." },
        };
      }
      return { data: { ok: true }, error: null };
    },
  } as unknown as DB;
  return { db, cache, rpcs };
}

describe("VibeRoom diagnostics and resilience", () => {
  const savedGroq = process.env.GROQ_API_KEY;
  const savedModel = process.env.GROQ_MODEL;
  const savedYt = process.env.YOUTUBE_API_KEY;

  afterEach(() => {
    mock.restoreAll();
    process.env.GROQ_API_KEY = savedGroq;
    process.env.GROQ_MODEL = savedModel;
    process.env.YOUTUBE_API_KEY = savedYt;
  });

  it("reports Groq disconnected, rate-limited, missing model, and connected without exposing keys", async () => {
    process.env.GROQ_API_KEY = "";
    const missing = await checkGroqHealth();
    assert.equal(missing.status, "disconnected");

    process.env.GROQ_API_KEY = "gsk_super_secret_do_not_leak";
    process.env.GROQ_MODEL = "openai/gpt-oss-120b";

    mock.method(globalThis, "fetch", async () =>
      new Response(JSON.stringify({ error: { message: "limit" } }), { status: 429 }),
    );
    const limited = await checkGroqHealth();
    assert.equal(limited.status, "rate_limited");
    assert.ok(!limited.detail.includes("gsk_super_secret"));

    mock.restoreAll();
    mock.method(globalThis, "fetch", async () =>
      new Response(
        JSON.stringify({ data: [{ id: "other-model", active: true }] }),
        { status: 200 },
      ),
    );
    const badModel = await checkGroqHealth();
    assert.equal(badModel.status, "error");
    assert.ok(badModel.detail.includes("not found"));

    mock.restoreAll();
    mock.method(globalThis, "fetch", async () =>
      new Response(
        JSON.stringify({
          data: [{ id: "openai/gpt-oss-120b", active: true }],
        }),
        { status: 200 },
      ),
    );
    const ok = await checkGroqHealth();
    assert.equal(ok.status, "connected");
    assert.ok(!ok.detail.includes("gsk_super_secret"));
  });

  it("reports YouTube disconnected/error, quota-limited, and connected cleanly", async () => {
    process.env.YOUTUBE_API_KEY = "";
    const missingYt = await checkYouTubeHealth(memoryDb().db);
    assert.ok(
      missingYt.status === "Disconnected" || missingYt.status === "Error",
    );

    process.env.YOUTUBE_API_KEY = "AIza_secret_youtube_token";
    mock.method(globalThis, "fetch", async () =>
      new Response(
        JSON.stringify({
          error: { errors: [{ reason: "quotaExceeded" }], message: "Quota" },
        }),
        { status: 403 },
      ),
    );
    const quota = await checkYouTubeHealth(memoryDb().db);
    assert.equal(quota.status, "Rate Limit Reached");
    assert.ok(!quota.detail.includes("AIza_secret"));

    mock.restoreAll();
    mock.method(globalThis, "fetch", async () =>
      new Response(JSON.stringify({ items: [{ id: "dQw4w9WgXcQ" }] }), {
        status: 200,
      }),
    );
    const healthy = await checkYouTubeHealth(memoryDb().db);
    assert.equal(healthy.status, "Connected");
  });

  it("resolves playlists with pagination while skipping malformed or deleted entries", async () => {
    process.env.YOUTUBE_API_KEY = "AIza_test_key";
    const { db } = memoryDb();
    const meta = playlistCatalog.find((p) => p.id === "party-hits");
    assert.ok(meta, "Expected party-hits in playlistCatalog");

    mock.method(globalThis, "fetch", async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url.includes("/search")) {
        const type = new URL(url).searchParams.get("type");
        return new Response(
          JSON.stringify({
            items: [
              type === "playlist"
                ? { id: { playlistId: "PLparty1234567890" } }
                : { id: { videoId: "validVid111" } },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("/playlists?")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: "PLparty1234567890",
                snippet: {
                  title: "Party Hits Mix",
                  description: "Dance floor energy",
                  thumbnails: { high: { url: "https://img.example/pl.jpg" } },
                },
                contentDetails: { itemCount: 25 },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("/playlistItems?")) {
        return new Response(
          JSON.stringify({
            nextPageToken: "PAGE_TWO",
            items: [
              { contentDetails: { videoId: "validVid111" } },
              { contentDetails: { videoId: "privateVid2" } },
              { contentDetails: {} },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "validVid111",
              snippet: {
                title: "Levitating",
                channelTitle: "Dua Lipa - Topic",
                description: "Official audio",
                thumbnails: { high: { url: "https://img.example/v1.jpg" } },
              },
              contentDetails: { duration: "PT3M23S" },
              status: { embeddable: true },
            },
            {
              id: "privateVid2",
              snippet: { title: "Private video", channelTitle: "" },
              status: { embeddable: false },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const resolved = await resolvePlaylist(db, meta!, "PLparty1234567890");
    assert.equal(resolved.nextPageToken, "PAGE_TWO");
    assert.equal(resolved.tracks.length, 1);
    assert.equal(resolved.tracks[0].videoId, "validVid111");
  });

  it("prioritizes occasion and language playlists and supports SSR playbackMode", () => {
    const ordered = prioritizePlaylists({
      ...defaults,
      occasion: "Onam",
      languages: ["Malayalam"],
    });
    assert.equal(ordered[0].id, "onam-special");
    assert.equal(loadPlaybackMode(), "youtube");
  });

  it("caches fallback buffer when 003 migration is missing and reports status safely", async () => {
    process.env.GROQ_API_KEY = "gsk_test_key";
    process.env.GROQ_MODEL = "openai/gpt-oss-120b";
    process.env.YOUTUBE_API_KEY = "yt_test_key";
    const { db, cache, rpcs } = memoryDb({ missingV3: true });

    mock.method(
      globalThis,
      "fetch",
      async (input: URL | RequestInfo, init?: RequestInit) => {
        const url = String(input);
        const rawBody = String(init?.body || "");
        if (url.includes("api.groq.com/openai/v1/models")) {
          return new Response(
            JSON.stringify({
              data: [{ id: "openai/gpt-oss-120b", active: true }],
            }),
            { status: 200 },
          );
        }
        if (url.includes("api.groq.com/openai/v1/chat/completions")) {
          if (rawBody.includes("recommendations")) {
            return new Response(
              JSON.stringify({
                choices: [
                  {
                    message: {
                      content: JSON.stringify({
                        recommendations: [
                          {
                            title: "Jeevamshamayi",
                            artist: "Harisankar",
                            language: "Malayalam",
                            genre: "Romantic",
                            search_query: "Jeevamshamayi Theevandi Official Audio",
                          },
                        ],
                      }),
                    },
                  },
                ],
              }),
              { status: 200 },
            );
          }
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      decision: "approved",
                      suitability_score: 92,
                      confidence: "high",
                      reason: "Suitable romantic Malayalam wedding song.",
                      explicit_content: "no",
                      genre: "Romantic",
                      mood: "Celebratory",
                    }),
                  },
                },
              ],
            }),
            { status: 200 },
          );
        }
      if (url.includes("/search?")) {
        return new Response(
          JSON.stringify({
            items: [{ id: { videoId: "abcdefghijk" } }],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "abcdefghijk",
              snippet: {
                title: "Jeevamshamayi",
                channelTitle: "Muzik247",
                description: "Theevandi Official Wedding Song",
                thumbnails: { high: { url: "https://img.example/j.jpg" } },
              },
              contentDetails: { duration: "PT4M10S" },
              status: { embeddable: true },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const prep = await prepare(db, actorId, {
      ...mockRoom,
      schemaV3Ready: false,
    });
    assert.ok(prep.prepared >= 1);
    assert.equal(prep.schemaV3Ready, false);
    assert.equal(prep.aiUsed, true);
    assert.ok(cache.has("djbuf:" + mockRoom.id + ":" + mockRoom.version));

    const promoted = await promoteCachedFallback(
      db,
      actorId,
      mockRoom,
      actorId,
    );
    assert.equal(promoted, true);
    assert.ok(rpcs.some((r) => r.name === "vr_command" && r.args.op === "record"));
    assert.ok(rpcs.some((r) => r.name === "vr_command" && r.args.op === "start"));

    const status = await systemStatus(db, { ...mockRoom, schemaV3Ready: false });
    assert.equal(status.services.groq.status, "connected");
    assert.equal(status.services.youtube.status, "connected");
    assert.equal(status.aiDj.schemaV3Ready, false);
  });
});
