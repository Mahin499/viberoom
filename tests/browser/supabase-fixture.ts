// A loopback-only transport fixture. The real PostgreSQL migration and Next API
// handlers run in the browser suite. Hosted auth, Realtime and provider traffic do not.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { databaseFixture } from "../database";
import { demoSongs } from "../../lib/demo";
import { digest } from "../../lib/server/db";
async function main() {
  const f = await databaseFixture();
  const sessions = new Map<string, Record<string, unknown>>();
  const rpcArgs: Record<string, string[]> = {
    vr_create: ["actor", "code", "config"],
    vr_command: ["actor", "code", "op", "payload"],
    vr_snapshot: ["actor", "code"],
    vr_limit: ["k", "maximum", "seconds"],
    vr_lock: ["k", "owner_token", "seconds"],
  };
  const longTrack = {
    ...demoSongs[0],
    videoId: "longvideo99",
    title:
      "Kesariya - Brahmāstra | Ranbir Kapoor | Alia Bhatt | Pritam | Arijit Singh | Official_Full_Audio_4K_Remastered_Version_2026",
    artist: "Sony Music India Official Artist Channel - Topic Very Long Name",
  };
  const liveTrack = {
    ...demoSongs[4],
    videoId: "livevideo77",
    title: "Tum Kya Kiya (Live)",
    artist: "Arijit Singh Live",
  };
  const tracks = demoSongs.map((s, i) => ({
    ...s,
    videoId: "testvideo" + String(i).padStart(2, "0"),
  }));
  const server = createServer(async (req, res) => {
    const send = (code: number, data: unknown) => {
      res.writeHead(code, {
        "content-type": "application/json",
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET,POST,OPTIONS,DELETE",
        "access-control-allow-headers":
          req.headers["access-control-request-headers"] || "*",
      });
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (req.method === "OPTIONS") return send(200, {});
      if (url.pathname === "/") return send(200, { ready: true });
      if (url.pathname === "/auth/v1/signup") {
        const id = randomUUID(),
          user = {
            id,
            aud: "authenticated",
            role: "authenticated",
            is_anonymous: true,
            app_metadata: {},
            user_metadata: {},
            created_at: new Date().toISOString(),
          };
        await f.db.query("insert into auth.users values ($1)", [id]);
        const jwt =
          [
            { alg: "HS256", typ: "JWT" },
            {
              sub: id,
              role: "authenticated",
              exp: Math.floor(Date.now() / 1000) + 3600,
            },
          ]
            .map((v) => Buffer.from(JSON.stringify(v)).toString("base64url"))
            .join(".") +
          "." +
          Buffer.from(randomUUID()).toString("base64url");
        sessions.set(jwt, user);
        return send(200, {
          access_token: jwt,
          token_type: "bearer",
          expires_in: 3600,
          refresh_token: randomUUID(),
          user,
        });
      }
      if (url.pathname === "/auth/v1/user") {
        const user = sessions.get(
          (req.headers.authorization || "").replace("Bearer ", ""),
        );
        return send(
          user ? 200 : 401,
          user || { message: "No fixture session" },
        );
      }
      if (req.headers.apikey !== "fixture-server")
        return send(403, { message: "Server fixture only" });
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        const op = url.pathname.split("/").pop()!;
        if (!rpcArgs[op]) return send(404, {});
        const parts = [];
        for await (const chunk of req) parts.push(chunk);
        const body = JSON.parse(Buffer.concat(parts).toString());
        try {
          return send(
            200,
            await f.rpc(
              op,
              rpcArgs[op].map((k) =>
                typeof body[k] === "object" && body[k] !== null
                  ? JSON.stringify(body[k])
                  : body[k],
              ),
            ),
          );
        } catch (e) {
          const err = e as { code: string; message: string };
          return send(400, { code: err.code, message: err.message });
        }
      }
      const path = url.pathname.split("/").pop();
      if (path === "search_cache") {
        const key = url.searchParams.get("id")?.slice(3);
        const song = [...tracks, longTrack, liveTrack].find(
          (t) => "video:" + t.videoId === key,
        );
        if (song) return send(200, [{ search_results: song }]);
        if (key === "search:" + digest("studio"))
          return send(200, [{ search_results: tracks }]);
        if (key === "search:" + digest("longtitle"))
          return send(200, [{ search_results: [longTrack] }]);
        if (key === "search:" + digest("tum"))
          return send(200, [{ search_results: [liveTrack] }]);
      }
      if (path === "work_locks" && req.method === "DELETE") {
        const k = url.searchParams.get("id")?.slice(3),
          v = url.searchParams.get("token")?.slice(3);
        await f.db.query("delete from work_locks where id=$1 and token=$2", [
          k,
          v,
        ]);
        return send(200, []);
      }
      return send(200, []);
    } catch {
      return send(500, { message: "Fixture failed" });
    }
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.listen(3191, "127.0.0.1");
}
void main();
