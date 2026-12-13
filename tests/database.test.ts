import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { databaseFixture } from "./database";
test("PostgreSQL room lifecycle with one host and three independent participants", async (t) => {
  const f = await databaseFixture();
  const { db, host, guests, cmd, add, snapshot, settings } = f;
  const ctrl = randomUUID();
  t.after(() => db.close());
  await t.test(
    "unique codes, membership, room isolation and restricted RPC grants",
    async () => {
      assert.equal((await snapshot()).guests, 3);
      assert.equal((await snapshot(guests[0])).role, "guest");
      await assert.rejects(
        f.rpc("vr_create", [host, f.code, JSON.stringify(settings)]),
        /unique/,
      );
      await assert.rejects(snapshot(randomUUID()), /Join this room/);
      await assert.rejects(cmd(guests[0], "close"), /Host permission/);
      const { rows } = await db.query<{ allowed: boolean }>(
        "select has_function_privilege('authenticated','vr_command(uuid,text,text,jsonb)','execute') allowed",
      );
      assert.equal(rows[0].allowed, false);
      await db.exec("set role authenticated");
      try {
        await assert.rejects(
          db.query("select * from queue_items"),
          /permission denied/,
        );
      } finally {
        await db.exec("reset role");
      }
    },
  );
  await t.test(
    "song moderation gates queue eligibility and initializes zero votes",
    async () => {
      await add(1);
      await add(2);
      await add(3);
      await add(4, "review_required");
      await add(5, "rejected");
      const r = await snapshot();
      assert.equal(r.queue.length, 3);
      assert.equal(r.queue[0].votes, 0);
      assert.equal(r.history.length, 5);
      assert.equal((await snapshot(guests[1])).history.length, 0);
      await assert.rejects(add(1), /already/);
      const review = r.history.find((h) => h.decision === "review_required")!;
      await assert.rejects(
        cmd(guests[1], "approve", { id: review.id }),
        /Host permission/,
      );
      await cmd(host, "approve", { id: review.id });
      assert.equal((await snapshot()).queue.length, 4);
    },
  );
  await t.test(
    "rank changes, duplicate votes, durable votes across leave and rejoin",
    async () => {
      const id = (await snapshot()).queue.find(
        (q) => q.song.title === "Track 2",
      )!.id;
      await cmd(guests[1], "vote", { id });
      await assert.rejects(cmd(guests[1], "vote", { id }), /already/);
      await cmd(guests[2], "vote", { id });
      await cmd(guests[1], "leave");
      assert.equal((await snapshot()).queue[0].votes, 2);
      await cmd(guests[1], "join");
      assert.equal((await snapshot(guests[1])).queue[0].voted, true);
    },
  );
  await t.test(
    "host lease, guest priority and duplicate advancement protection",
    async () => {
      await add(7, "approved", "AI DJ", host);
      assert.deepEqual(await cmd(host, "lease", { controller: ctrl }), {
        owned: true,
      });
      assert.deepEqual(await cmd(host, "lease", { controller: randomUUID() }), {
        owned: false,
      });
      await assert.rejects(
        cmd(host, "start", { controller: randomUUID(), expected: null }),
        /another host tab/,
      );
      await cmd(host, "start", { controller: ctrl, expected: null });
      let r = await snapshot();
      assert.equal(r.current?.song.title, "Track 2");
      const expected = r.current!.id;
      await cmd(guests[0], "skip", { expected });
      await assert.rejects(cmd(guests[0], "skip", { expected }), /already/);
      await cmd(guests[0], "leave");
      assert.equal((await snapshot()).skipVotes, 1);
      await cmd(guests[0], "join");
      assert.equal((await snapshot(guests[0])).skipVoted, true);
      await Promise.all([
        cmd(guests[1], "skip", { expected }),
        cmd(host, "admin-skip", { expected, controller: ctrl }),
        cmd(host, "ended", { expected, controller: ctrl }),
      ]);
      r = await snapshot();
      assert.equal(r.current?.song.title, "Track 1");
      assert.equal(r.skipVotes, 0);
      assert.equal(r.recent.length, 2);
      const id = r.queue[0].id;
      await cmd(guests[2], "vote", { id });
      await cmd(host, "admin-skip", {
        expected: r.current!.id,
        controller: ctrl,
      });
      assert.equal(
        (await snapshot()).current?.song.title,
        r.queue[0].song.title,
      );
    },
  );
  await t.test(
    "criteria changes hold queued songs, preserve votes and reject stale evaluations",
    async () => {
      const before = await snapshot(),
        id = before.queue[0].id;
      await cmd(guests[1], "vote", { id });
      await cmd(host, "settings", {
        settings: { ...settings, occasion: "Study Session" },
        version: 1,
      });
      assert.equal((await snapshot()).queue.length, 0);
      assert.equal((await snapshot()).current?.id, before.current?.id);
      await assert.rejects(add(8), /criteria changed/);
      await cmd(host, "recheck", {
        item: id,
        song: before.queue[0].song,
        decision: "approved",
        reason: "Fresh assessment",
        source: "Guest Queue",
        version: 2,
      });
      assert.equal((await snapshot()).queue[0].votes, 1);
      await cmd(host, "close");
      assert.equal((await snapshot(guests[2])).status, "closed");
      await assert.rejects(cmd(guests[2], "vote", { id }), /ended/);
    },
  );
  await t.test(
    "retention deletes expired room data and presence is room scoped",
    async () => {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        guests[0],
      ]);
      assert.equal(
        (
          await db.query<{ v: boolean }>(
            "select vr_presence_allowed('vr:'||id::text) v from rooms",
          )
        ).rows[0].v,
        false,
      );
      await db.exec(
        "update rooms set created_at=now()-interval '29 days';select vr_cleanup()",
      );
      assert.equal((await db.query("select * from rooms")).rows.length, 0);
    },
  );
});
test("AI fallback buffer, 32 consecutive non-repeating transitions, canonical deduplication, guest override and manual re-request", async (t) => {
  const f = await databaseFixture();
  const { db, host, guests, cmd, add, snapshot, song } = f;
  const ctrl = randomUUID();
  t.after(() => db.close());
  await cmd(host, "lease", { controller: ctrl });
  const batch = Array.from({ length: 35 }, (_, i) => ({
    song: { ...song(20 + i), title: "Unique Song " + (20 + i) },
    source: "AI DJ",
    reason: "Occasion match",
  }));
  await cmd(host, "buffer", { version: 1, items: batch });
  let r = await snapshot();
  assert.ok(r.preparedNext);
  assert.equal(r.preparedNext.song.videoId, song(20).videoId);
  assert.equal(r.bufferCount, 34);
  assert.equal(r.queue.length, 0);

  await cmd(host, "start", { controller: ctrl, expected: null });
  r = await snapshot();
  assert.equal(r.current?.song.videoId, song(20).videoId);
  assert.equal(r.preparedNext?.song.videoId, song(21).videoId);

  const seenIds = new Set<string>([r.current!.song.videoId]);
  const seenTitles = new Set<string>([r.current!.song.title]);
  for (let step = 0; step < 32; step++) {
    if (step === 3) {
      await add(99, "approved", "Guest Queue", guests[0], 1);
      assert.equal((await snapshot()).queue.length, 1);
    }
    const op = step % 2 === 0 ? "admin-skip" : "ended";
    await cmd(host, op, { controller: ctrl, expected: r.current!.id });
    r = await snapshot();
    assert.ok(r.current);
    if (step === 3) {
      assert.equal(r.current.song.videoId, song(99).videoId);
    }
    assert.equal(seenIds.has(r.current.song.videoId), false);
    assert.equal(seenTitles.has(r.current.song.title), false);
    seenIds.add(r.current.song.videoId);
    seenTitles.add(r.current.song.title);
  }
  assert.equal(seenIds.size, 33);
  assert.equal(seenTitles.size, 33);

  // Attempt to buffer Live / Lyric versions of already-played song 20 with new video IDs.
  await cmd(host, "buffer", {
    version: 1,
    items: [
      {
        song: {
          ...song(20),
          videoId: "altvid00020",
          title: "Unique Song 20 (Live)",
        },
        source: "AI DJ",
        reason: "Duplicate variant",
      },
      {
        song: {
          ...song(20),
          videoId: "altvid00021",
          title: "Unique Song 20 (Lyrics)",
        },
        source: "AI DJ",
        reason: "Duplicate variant",
      },
    ],
  });
  r = await snapshot();
  assert.notEqual(r.preparedNext?.song.videoId, "altvid00020");
  assert.notEqual(r.preparedNext?.song.videoId, "altvid00021");

  // Manual guest re-request of a previously played song IS allowed while AI DJ still excludes it.
  await cmd(guests[0], "record", {
    song: { ...song(20), title: "Unique Song 20" },
    decision: "approved",
    reason: "Manual guest request",
    version: 1,
    source: "Guest Queue",
  });
  assert.ok((await snapshot()).queue.some((q) => q.song.videoId === song(20).videoId));

  const hist = r.playedHistory || [];
  assert.ok(hist.some((h) => h.result === "skipped"));
  assert.ok(hist.some((h) => h.result === "completed"));
  assert.ok(hist.some((h) => h.result === "playing"));

  await cmd(host, "settings", {
    settings: { ...f.settings, occasion: "Road Trip" },
    version: 1,
  });
  r = await snapshot();
  assert.equal(r.preparedNext, null);
  assert.equal(r.bufferCount, 0);
  // Session playback history persists even after occasion changes.
  assert.ok((r.playedHistory || []).length >= 33);
});
