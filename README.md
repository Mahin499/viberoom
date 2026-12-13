# VibeRoom

**One Room. Everyone’s Music.**

A host plays music through one speaker. Guests join by QR or room code, request tracks and vote on the queue. The host’s browser owns the player. The room, moderation history and votes live in PostgreSQL.

## Run locally

Use Node.js 22 or later and npm. From this directory run:

```sh
npm ci
npm run dev
```

Open [VibeRoom](http://localhost:3000). Select **Explore demo** to try a host dashboard, guest controller, voting, music search, moderation decisions, review overrides and playback without credentials. Click **Start music** for the original 32-second demo instrumental. The sample tracks share that instrumental. The demo stores its own data in local browser storage and its guest link opens a local simulation on each device.

For a live room, configure the services below, restart the app, enter a host name and choose **Enter room**. Connect the host device to the speaker using its operating system’s audio output settings. Keep the host tab open. Guests can scan the QR code with their phone camera, use the in-app scanner, or paste the six-character code. Camera access requires HTTPS or localhost.

## Configure a live installation

1. **Create a Supabase project.** Create a project in the Supabase dashboard and wait for provisioning. In Project Settings, copy the project URL and the browser publishable or legacy anonymous key. Use the matching server secret or legacy service-role key only on the server. [Supabase API keys](https://supabase.com/docs/guides/api/api-keys)
2. **Enable anonymous sign-ins.** Enable anonymous sign-ins in Authentication settings. Set the site URL to the deployment origin and review the provider’s sign-up rate limits. Anonymous browser sessions persist across refreshes. Clearing storage or using a new profile creates a new identity. [Anonymous authentication](https://supabase.com/docs/guides/auth/auth-anonymous)
3. **Apply the migrations.** In a fresh project’s SQL editor, run `supabase/migrations/001_viberoom.sql`, then `002_presence_and_retention.sql`. Run each file once, in order. The first creates room tables, indexes, RLS, permissions, voting transactions and the Realtime publication entry. The second creates private presence policies and a daily maintenance job. The SQL editor requires permission to enable `pg_cron`. The same migrations can be applied with the Supabase CLI against a linked project. [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart)
4. **Verify Realtime.** Confirm that `public.room_signals` belongs to the `supabase_realtime` publication and that private channels are available. The room channel publishes revision changes. Clients then fetch a membership-authorized snapshot. A separate private Presence channel identifies online participant seats. Heartbeats and periodic reads restore state after connection loss. [Realtime authorization](https://supabase.com/docs/guides/realtime/authorization)
5. **Create a Groq key.** Create a project API key in GroqCloud. The default model is `openai/gpt-oss-120b`. Choose a model supporting strict JSON Schema if you override it. Both provider output and input are validated server-side. [Groq keys](https://console.groq.com/keys) · [Structured outputs](https://console.groq.com/docs/structured-outputs)
6. **Enable YouTube search.** Create or choose a Google Cloud project, enable YouTube Data API v3, create an API key and restrict it to that API. Search and video detail requests originate from the server. Set a daily quota appropriate for the event. [YouTube Data API setup](https://developers.google.com/youtube/v3/getting-started)
7. **Set environment variables.** Copy `.env.example` to `.env.local`, fill in the values below and restart Next.js. The lockfile pins the installed package versions. The two browser Supabase values are embedded at build time.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser publishable or anonymous key |
| `SUPABASE_SERVICE_ROLE_KEY` | Private server credential for verified users, scoped transactions and provider caches |
| `GROQ_API_KEY` | Private GroqCloud key |
| `GROQ_MODEL` | Configurable structured-output model |
| `YOUTUBE_API_KEY` | Private YouTube Data API v3 key |
| `NEXT_PUBLIC_APP_URL` | Canonical application origin for metadata |

### GitHub and Vercel

1. Create an empty GitHub repository under your chosen account. Keep `.env.local`, local credentials and `.vercel/` out of Git. The repository includes the source, lockfile, migration SQL, original artwork and tests.
2. Add the GitHub remote and push `main` from this directory. For a new checkout that has no commit yet, stage and commit the source first.

   ```sh
   git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPOSITORY.git
   git push -u origin main
   ```

3. Import that repository in Vercel with the **Next.js** preset and this directory as the root. If you already deployed the project through the CLI, use its **Settings → Git** screen to connect the repository. Use a supported Node.js runtime of version 22 or later. The normal build command is `npm run build`. [Next.js on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs)
4. Add the environment variables to the relevant Vercel environments. Set the canonical URL to the HTTPS production domain. Deploy or redeploy after changing variables. The Next.js route handler supplies the Vercel Functions backend. Supabase supplies durable state and Realtime.
5. Open the production URL and create a room. Scan the displayed QR code on a different device. Invitations use the current browser origin so the deployed domain appears in the QR. Check manual joining from a separate browser profile as well.
6. With live credentials, search for a real song, submit it, inspect the assessment, start host playback, then exercise upvotes and skip votes from three guest sessions. Refresh the host, confirm the queue survives, and close the room. Check **Settings → Reviews** for any request awaiting a decision.

## Playback and moderation

- **Queue order.** Eligible participant requests rank by vote count, addition time and stable item ID. New items start at zero. A participant has one vote per item and one skip vote per playback instance. Disconnecting changes presence and retains both vote records.
- **Advancement.** The room row lock, expected playback ID and host controller lease coordinate track completion, playback errors, administrator skips and the skip threshold. The next selection prefers the participant queue, then validated AI DJ selections, then the occasion playlist. Three consecutive unavailable tracks suspend automatic retries.
- **YouTube.** Searches run on submission. Verified video details provide duration, embeddability, artwork and channel data. Ranking favors Topic releases and official audio. The official IFrame Player stays mounted in the active host dashboard. A user gesture may be required to start. Browser, regional, account and embedding restrictions can affect playback. YouTube controls ads inside the embed. [IFrame Player API](https://developers.google.com/youtube/iframe_api_reference)
- **Other audio.** `lib/player.ts` defines the playback provider contract. Its HTML audio implementation accepts a URL resolver and plays the bundled original demo audio. A host-file integration can supply a local blob URL or an appropriately licensed audio URL. The shipped live search and queue use YouTube.
- **Moderation.** The server verifies room membership, reads the current settings, retrieves trusted provider metadata and submits an assessment to Groq. Strict, Balanced and Relaxed use thresholds of 85, 65 and 40. Low confidence requires review. The explicit filter evaluates confirmed explicit content independently. Provider errors leave the request pending with no invented score. A host can review requests and enable administrator override for rejected songs.
- **Changing an occasion.** Changing criteria puts existing participant requests on hold immediately and removes previously prepared automatic tracks. The host dashboard rechecks held songs in batches. Eligible tracks keep their original votes. The current track continues. A settings-version check prevents stale model responses from entering the queue.
- **AI DJ and fallback.** The host prepares recommendations in small batches. Suggestions must match verified YouTube search results and pass the room’s moderation rules. Configure a fallback YouTube playlist ID under **Settings → Playback**, or populate `occasion_playlists` with occasion/language mappings. Built-in occasion selections resolve through YouTube when a playlist ID is absent. With filtering enabled, an unassessed fallback needs host approval if Groq is unavailable.
- **Storage and quotas.** The database caches submitted searches for six hours, verified video metadata for one day, AI suggestions for one hour and moderation decisions for seven days. Moderation keys include the video, complete criteria, model and prompt version. Database-backed locks deduplicate outstanding work. Per-identity rate limits constrain joins, room creation and costly requests. The daily retention job closes event rooms after 27 days and purges them after 28 days.
- **Appearance and offline behavior.** Appearance choices persist locally. The manifest, icons and service worker support installation and an offline page. Live voting, synchronization and online playback require network access. The offline worker registers in production builds.

## Source map

| Location | Responsibility |
| --- | --- |
| `app/`, `components/` | App Router pages, role selection, host and guest dashboards, settings, player and QR scanner |
| `app/api/[...path]/route.ts` | Authenticated room, music, voting, playback, AI and moderation routes |
| `hooks/useRoom.ts` | Snapshot reconciliation, presence, heartbeat, playback lease and isolated demo state |
| `lib/model.ts`, `lib/demo.ts` | Shared schemas, occasion catalog, settings and simulation |
| `lib/server/` | Database access, YouTube search, Groq moderation, recommendation resolution and caching |
| `supabase/migrations/` | PostgreSQL schema, room transactions, RLS, private presence and retention |
| `tests/` | Unit, SQL integration, provider contract and browser tests |

## Verification

```sh
npm run lint
npx tsc --noEmit
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

On a machine with Chrome installed, set `PLAYWRIGHT_CHANNEL=chrome` to run the browser suite against it. In PowerShell, use `$env:PLAYWRIGHT_CHANNEL='chrome'`. The suite starts its own loopback servers on ports 3190 and 3191. Its credentials and auth transport exist only in the test harness.

- **SQL and logic tests** exercise the real migrations in PGlite PostgreSQL, room isolation, voting, concurrent advancement requests, moderation, settings-version changes, review permissions, cleanup and cache behavior. Provider contract tests use controlled HTTP responses for approvals, malformed responses, quota failures, recommendations and fallback.
- **Browser tests** exercise the landing page, theme persistence, demo playback, approval and rejection, mobile guest controls, QR invitations, persistent votes, host refresh and closure. One scenario uses four independent Chrome browser contexts with real Next.js handlers and PostgreSQL room transactions. Hosted auth, WebSocket delivery and YouTube playback are represented by local fixtures or the reconnect polling path. Screenshots are written under the ignored `test-results/visuals/` directory.
- **External verification** requires project credentials. Live Groq decisions, YouTube search and inline playback, hosted Supabase Auth/Realtime, physical camera permission flows and Bluetooth output require a configured production smoke test.

Created with Love ❤️ by Mahin
