import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../lib/server/groq";
import { search, verified } from "../lib/server/youtube";
import { prepare } from "../lib/server/room";
import { newDemo, demoSongs } from "../lib/demo";
import { defaults } from "../lib/model";
import type { DB } from "../lib/server/db";

function providerFixture() {
  const tables = new Map<string, Map<string, Record<string, unknown>>>();
  const commands: Record<string, unknown>[] = [];
  const db = {
    from(table: string) {
      let key = "";
      const rows = tables.get(table) ?? new Map();
      tables.set(table, rows);
      const chain = {
        select: () => chain,
        eq: (field: string, value: string) => {
          if (field === "id" || field === "room_id") key = value;
          return chain;
        },
        gt: () => chain,
        in: () => chain,
        limit: () => chain,
        maybeSingle: async () => ({ data: rows.get(key) || null }),
        upsert: async (row: Record<string, unknown>) => {
          rows.set(String(row.id || row.room_id), row);
        },
        delete: () => chain,
      };
      return chain;
    },
    rpc: async (op: string, args: Record<string, unknown>) => {
      if (op === "vr_command") commands.push(args);
      return { data: op === "vr_lock" ? true : {}, error: null };
    },
  } as unknown as DB;
  return { db, commands };
}
const result = {
  decision: "approved",
  suitability_score: 90,
  confidence: "high",
  explicit_content: "no",
  reason: "The mood suits this setting.",
  genre: "Pop",
  mood: "Festive",
};
const chat = (content: unknown) =>
  Response.json({
    choices: [{ message: { content: JSON.stringify(content) } }],
  });
function video(id: string, topic: boolean) {
  return {
    id,
    snippet: {
      title: topic ? "Lantern Waltz" : "Lantern Waltz Official Video",
      channelTitle: topic ? "River Ensemble - Topic" : "River Ensemble",
      categoryId: "10",
      thumbnails: {
        high: { url: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" },
      },
    },
    contentDetails: { duration: "PT3M12S" },
    status: { embeddable: true, privacyStatus: "public" },
  };
}
test("provider contracts, cache reuse, fail-closed decisions and validated DJ selection", async (t) => {
  const original = globalThis.fetch,
    oldGroq = process.env.GROQ_API_KEY,
    oldYt = process.env.YOUTUBE_API_KEY;
  process.env.GROQ_API_KEY = "fixture";
  process.env.YOUTUBE_API_KEY = "fixture";
  t.after(() => {
    globalThis.fetch = original;
    for (const [k, v] of [
      ["GROQ_API_KEY", oldGroq],
      ["YOUTUBE_API_KEY", oldYt],
    ] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  await t.test(
    "structured moderation is cached by model and criteria",
    async () => {
      const { db } = providerFixture();
      let calls = 0;
      globalThis.fetch = async (input, options) => {
        assert.equal(
          String(input),
          "https://api.groq.com/openai/v1/chat/completions",
        );
        const body = JSON.parse(String(options?.body));
        assert.equal(body.response_format.json_schema.strict, true);
        assert.ok(JSON.parse(body.messages[1].content).metadata.title);
        calls++;
        return chat(result);
      };
      assert.equal(
        (await evaluate(db, demoSongs[0], defaults, "Guest Queue")).decision,
        "approved",
      );
      await evaluate(db, demoSongs[0], defaults, "Guest Queue");
      assert.equal(calls, 1);
      await evaluate(
        db,
        demoSongs[0],
        { ...defaults, occasion: "Road Trip" },
        "Guest Queue",
      );
      assert.equal(calls, 2);
    },
  );
  await t.test(
    "rate limits and invalid responses require review with no made-up score",
    async () => {
      for (const response of [
        new Response("", { status: 429 }),
        chat({ decision: "unrecognized" }),
      ]) {
        globalThis.fetch = async () => response;
        const v = await evaluate(
          providerFixture().db,
          demoSongs[0],
          defaults,
          "Guest Queue",
        );
        assert.equal(v.decision, "review_required");
        assert.equal(v.evaluation, null);
      }
    },
  );
  await t.test(
    "verified YouTube metadata, embedding restrictions and quota errors",
    async () => {
      const { db } = providerFixture();
      let calls = 0;
      globalThis.fetch = async (input) => {
        calls++;
        const u = new URL(String(input));
        if (u.pathname.endsWith("/search"))
          return Response.json({
            items: [
              { id: { videoId: "testvideo01" } },
              { id: { videoId: "testvideo02" } },
            ],
          });
        return Response.json({
          items: [video("testvideo01", false), video("testvideo02", true)],
        });
      };
      const s = await search(db, "Lantern");
      assert.equal(s[0].videoId, "testvideo02");
      assert.equal(s[0].duration, 192);
      await search(db, "lantern");
      assert.equal(calls, 2);
      globalThis.fetch = async () =>
        Response.json({
          items: [
            {
              ...video("testvideo03", false),
              status: { embeddable: false, privacyStatus: "public" },
            },
          ],
        });
      await assert.rejects(verified(db, "testvideo03"), /cannot be embedded/);
      globalThis.fetch = async () => new Response("", { status: 403 });
      await assert.rejects(search(db, "new query"), /quota/);
    },
  );
  await t.test(
    "AI suggestions resolve to verified IDs and fall back to a configured playlist",
    async () => {
      for (const fallback of [false, true]) {
        const { db, commands } = providerFixture();
        const room = newDemo();
        room.queue = [];
        room.history = [];
        room.settings = {
          ...room.settings,
          playlist: "PLfixture",
          aiFilter: true,
        };
        let recommended = 0;
        globalThis.fetch = async (input, options) => {
          const u = new URL(String(input));
          if (u.hostname === "api.groq.com") {
            const b = JSON.parse(String(options?.body));
            if (b.messages[0].content.startsWith("Suggest")) {
              recommended++;
              return fallback
                ? new Response("", { status: 503 })
                : chat({
                    recommendations: [
                      {
                        title: "Lantern Waltz",
                        artist: "River Ensemble",
                        genre: "Pop",
                        language: "English",
                        search_query: "Lantern Waltz River Ensemble",
                      },
                    ],
                  });
            }
            return chat(result);
          }
          if (u.pathname.endsWith("/playlistItems"))
            return Response.json({
              items: [{ contentDetails: { videoId: "testvideo02" } }],
            });
          if (u.pathname.endsWith("/search"))
            return Response.json({
              items: [{ id: { videoId: "testvideo02" } }],
            });
          return Response.json({ items: [video("testvideo02", true)] });
        };
        const out = await prepare(db, "actor", room);
        assert.equal(out.prepared, 1);
        assert.equal(recommended, 1);
        assert.equal(commands[0].op, "buffer");
        const buffered = (
          commands[0].payload as {
            items: { song: { videoId: string }; source: string }[];
          }
        ).items[0];
        assert.equal(buffered.song.videoId, "testvideo02");
        assert.equal(buffered.source, fallback ? "Occasion Playlist" : "AI DJ");
      }
    },
  );
  await t.test(
    "prepare avoids duplicate recordings of already-played songs by normalized title",
    async () => {
      const { db, commands } = providerFixture();
      const room = newDemo();
      room.queue = [];
      room.history = [];
      room.preparedNext = null;
      room.playedHistory = [
        {
          videoId: "oldvid99999",
          title: "Lantern Waltz (Official Audio)",
          artist: "River Ensemble",
          source: "AI DJ",
          result: "completed",
          playedAt: new Date().toISOString(),
        },
      ];
      globalThis.fetch = async (input, options) => {
        const u = new URL(String(input));
        if (u.hostname === "api.groq.com") {
          const b = JSON.parse(String(options?.body));
          if (b.messages[0].content.startsWith("Suggest")) {
            return chat({
              recommendations: [
                {
                  title: "Lantern Waltz (Live)",
                  artist: "River Ensemble",
                  genre: "Pop",
                  language: "English",
                  search_query: "Lantern Waltz Live",
                },
                {
                  title: "Fresh Horizon",
                  artist: "River Ensemble",
                  genre: "Pop",
                  language: "English",
                  search_query: "Fresh Horizon River Ensemble",
                },
              ],
            });
          }
          return chat(result);
        }
        if (u.pathname.endsWith("/search"))
          return Response.json({
            items: [{ id: { videoId: "freshvid001" } }],
          });
        return Response.json({
          items: [
            {
              ...video("freshvid001", true),
              snippet: {
                ...video("freshvid001", true).snippet,
                title: "Fresh Horizon",
              },
            },
          ],
        });
      };
      const out = await prepare(db, "actor", room);
      assert.equal(out.prepared, 1);
      const buffered = (
        commands[0].payload as {
          items: { song: { videoId: string; title: string } }[];
        }
      ).items;
      assert.equal(buffered.length, 1);
      assert.equal(buffered[0].song.videoId, "freshvid001");
    },
  );
  await t.test(
    "retries with variety hint when Groq returns only already-played songs",
    async () => {
      const { db, commands } = providerFixture();
      const room = newDemo();
      room.queue = [];
      room.history = [];
      room.preparedNext = null;
      room.playedHistory = [
        {
          videoId: "oldvid11111",
          title: "Shape of You",
          artist: "Ed Sheeran",
          source: "AI DJ",
          result: "skipped",
          playedAt: new Date().toISOString(),
        },
      ];
      let suggestCalls = 0;
      globalThis.fetch = async (input, options) => {
        const u = new URL(String(input));
        if (u.hostname === "api.groq.com") {
          const b = JSON.parse(String(options?.body));
          if (b.messages[0].content.startsWith("Suggest")) {
            suggestCalls++;
            return chat({
              recommendations:
                suggestCalls === 1
                  ? [
                      {
                        title: "Shape of You (Live)",
                        artist: "Ed Sheeran",
                        genre: "Pop",
                        language: "English",
                        search_query: "Shape of You Live",
                      },
                    ]
                  : [
                      {
                        title: "Counting Stars",
                        artist: "OneRepublic",
                        genre: "Pop",
                        language: "English",
                        search_query: "Counting Stars OneRepublic",
                      },
                    ],
            });
          }
          return chat(result);
        }
        if (u.pathname.endsWith("/search"))
          return Response.json({
            items: [{ id: { videoId: "countvid001" } }],
          });
        return Response.json({
          items: [
            {
              ...video("countvid001", true),
              snippet: {
                ...video("countvid001", true).snippet,
                title: "Counting Stars",
                channelTitle: "OneRepublic - Topic",
              },
            },
          ],
        });
      };
      const out = await prepare(db, "actor", room);
      assert.equal(suggestCalls, 2);
      assert.equal(out.prepared, 1);
      const buffered = (
        commands[0].payload as {
          items: { song: { videoId: string; title: string } }[];
        }
      ).items;
      assert.equal(buffered[0].song.videoId, "countvid001");
    },
  );
});
