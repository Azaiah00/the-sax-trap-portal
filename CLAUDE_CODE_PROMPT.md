# Build prompt: The Sax Trap Portal

You are building **The Sax Trap Portal**, a private two-person workspace for The Sax Trap, a beat label.

- **Fred** makes the beats. He uploads each beat here, and he adds every link tied to the label (socials, music platforms, stores).
- **Azaiah** (Gedji) makes the visuals. He grabs a beat from the portal, makes the visualizer in 16:9 and 9:16, and puts the finished videos back on that beat.
- The portal tracks all of that work from "beat uploaded" to "posted everywhere", and keeps every beat's files, captions and links ready to post on all socials.

Only Fred and Azaiah use it. There is no public side. Build it to the same standard as our Candy Shop portal, which is the reference build.

Work in this folder. It is not a git repo yet: run `git init -b main` and `git remote add origin https://github.com/Azaiah00/the-sax-trap-portal.git` (the GitHub repo exists and is empty). Read these before writing code:

1. `docs/PRODUCT-SPEC.md` — every screen, the beat pipeline, roles, rules.
2. `docs/DESIGN-DIRECTION.md` — the look. `brand/` holds the real logo and look references. Open the images.
3. `docs/SUPABASE-SETUP.md` and `supabase/migrations/0001_saxtrap_init.sql` — the database and file storage, how they are isolated, what you may and may not do.
4. `.env.example` — every environment variable. Names only.
5. The reference build: `C:\Users\azaia\OneDrive\candy-shop-portal` (run `git pull` there first; the local copy was one commit behind). Read its `README.md`, `CLAUDE_CODE_PROMPT.md`, `server/`, `shared/`, `src/lib/`, `src/components/` and `e2e/`. Candy Shop stores files in Cloudflare R2. **This portal does not use Cloudflare at all.** Everything is on Supabase. Reuse Candy Shop's thumbnails, waveform peaks, viewer, zip download and UI patterns, but not `server/r2.ts`.

---

## 1. Architecture

Same shape as Candy Shop, with a real database instead of a JSON document and Supabase Storage instead of R2. One backend: Supabase.

| Layer | Choice |
|---|---|
| Front end | Vite + React 19 + TypeScript SPA, react-router-dom 6, one lazy chunk per section, lucide-react icons, fonts self-hosted through @fontsource |
| API | Netlify Functions v2, one router under `/api/*` (`netlify/functions/api.mts` → `server/handler.ts`), bundled with esbuild, Node 22 |
| Database | Supabase Postgres, schema `saxtrap`, in our shared project. Reached **only from the server**, as the Postgres role `saxtrap_app`, through the transaction pooler |
| Files | Supabase Storage, private bucket `saxtrap-portal` in the same project. Browser uploads straight to Storage with resumable (TUS) uploads on a signed upload URL; downloads and playback use short-lived signed URLs. See "File storage" below |
| Login | Two PINs (Fred, Azaiah). HMAC-signed token in localStorage, sent as `Authorization: Bearer`. Copy `server/auth.ts` and change the role set to `'fred' | 'azaiah'` |
| Hosting | Netlify, deployed from GitHub `main` |

### Database access (read this twice)

- Use the `postgres` package (porsager) with `DATABASE_URL`. The URL points at the **shared pooler in transaction mode (port 6543)**, so create the client with `prepare: false`, `max: 1`, `idle_timeout: 20`, and `ssl: 'require'`. Build the client once per function instance and reuse it.
- The role's `search_path` is `saxtrap`, but still write `saxtrap.table` in every query.
- **All database work goes through `DATABASE_URL` as `saxtrap_app`. Never query tables through `@supabase/supabase-js` or the Data API, and never use the anon key.** This project shares its database with live client apps (BNG Remodel CRM, finance, salon hub, media vault). The `saxtrap_app` role can only touch the `saxtrap` schema. That isolation is the point. The `saxtrap` schema is not exposed in the Data API and must stay that way.
- Never put a database URL, key or PIN in client code, in a `VITE_` variable, in a URL, in a log line or in git.
- Put all SQL in `server/db/` behind small typed functions (`beats.ts`, `files.ts`, `posts.ts`, `links.ts`, `tasks.ts`, `activity.ts`…). Parameterised queries only. Anything that changes more than one row or table runs in one transaction (`sql.begin`).
- Every write endpoint takes a client-generated op id and records it in `saxtrap.ops_seen` inside the same transaction, so a retry from a weak phone connection never doubles a write. Prune rows older than 7 days opportunistically.
- Every write also inserts one `saxtrap.activity` row in the same transaction.
- Soft delete everywhere (`deleted_at`). Trash keeps things 30 days. Purging a file deletes its Storage object (and its thumbnail) too.

### File storage (Supabase Storage)

- Bucket: `saxtrap-portal`, private, 5 GB per file, created by the migration. It has no storage policies, so nothing reaches it without a signed URL.
- The server uses `@supabase/supabase-js` **for Storage only**, created with `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (a secret API key made just for this portal, so it can be revoked on its own). That key can reach the whole project, so treat it as the most dangerous value in the app:
  - it exists only in `server/storage/supabase.ts`; nothing else imports the client;
  - every call is hard-wired to the bucket name from `STORAGE_BUCKET`; object paths are built by the server from ids (`beats/<beat id>/<slot>/<file id>-<safe name>`), never taken from the request;
  - never call `.from('<table>')`, `.rpc()` or any other bucket with it; add a unit test that fails if `server/` references another bucket or a table call on that client;
  - it never appears in a response, a log line or the bundle.
- **Upload flow**: client asks `POST /api/files` (owner, slot, name, size, mime) → server checks the token, inserts a `saxtrap.files` row with `upload_state = 'pending'`, calls `createSignedUploadUrl(path)` and returns the path and token → the browser uploads with `tus-js-client` to `https://<project ref>.storage.supabase.co/storage/v1/upload/resumable`, sending the token in the `x-signature` header, 6 MB chunks, with retries and resume after a dropped connection → client calls `POST /api/files/:id/complete` → server confirms the object exists and its size matches, then marks the row `complete` and runs the pipeline rules. Check the current Supabase docs for resumable uploads with signed URLs before you write this; follow the docs if they differ from this outline.
- A signed upload token lasts 2 hours. If an upload outlives it, request a fresh token for the same file row and continue; if Storage will not resume across tokens, restart that file and say so in the UI.
- **Download and playback**: `GET /api/files/:id/url` returns a signed URL that expires in 10 minutes (`createSignedUrl`, with the `download` option when the user wants the file saved under its real name). Audio and video elements use signed URLs and must keep working with range requests and seeking; refresh the URL quietly when it expires mid-session.
- Thumbnails and waveform peaks are made in the browser as in Candy Shop. Thumbnails are small objects under `thumbs/`; peaks live in the `files.peaks` column.
- Pending rows older than 24 hours with no object are cleaned up opportunistically.
- **Storage is shared with our other apps** (100 GB of files and 250 GB of transfer a month across the whole org). So: show "Storage used by The Sax Trap" (sum of `size_bytes` for current and old versions) in Brand kit / Settings with a soft warning at `STORAGE_WARN_GB`; never autoplay full videos in lists (posters only, load the video on tap); set `preload="none"` or `metadata`; let old visual versions be purged by hand from the beat page.

### Schema changes

- `supabase/migrations/0001_saxtrap_init.sql` is the starting schema. It has been tested: it runs twice cleanly, and the app role is refused on every other schema. Azaiah (or Claude in the Claude app, with his yes) runs it in the Supabase SQL Editor. **You do not have access to the live database and must not ask for the postgres password.**
- If you need a schema change, add the next numbered file in `supabase/migrations/`, keep it idempotent, keep it inside the `saxtrap` schema, and list it in your final hand-off so it gets run. Never write SQL that touches `public`, `bng`, `finance`, `auth`, `storage` or any other schema (the one bucket row in `0001` is the only exception, and it is already written).
- Improve the schema where the product needs it. It is a starting point, not a cage.

### Local development and tests (no cloud needed)

- `npm run local` builds the app and serves it with the API on port 8787, like Candy Shop.
- Locally the database is **PGlite** (`@electric-sql/pglite`, Postgres in-process, data in `.data/pg`). On boot it creates stub roles `anon` and `authenticated` if missing, then applies every file in `supabase/migrations/` in order. Production and local run the same SQL through one tiny `Db` interface (`query`, `tx`) with two adapters (`postgres` and PGlite). No second data implementation.
- Locally files go to `.data/files`. Run `@tus/server` with `@tus/file-store` inside the local server so the browser uses exactly the same TUS upload code as production, and serve local "signed" download URLs from the same server with range support. One storage interface on the server (`createUpload`, `confirm`, `signDownload`, `remove`), two adapters (Supabase, local).
- Driver choice: `DATABASE_URL` set → Postgres. Not set → PGlite. `SUPABASE_URL` and `SUPABASE_SECRET_KEY` set → Supabase Storage. Not set → local folder. Log which pair is active at boot, never the values.
- Local default PINs come from `.env.local` (gitignored). If it is missing, local mode uses `1111` (Fred) and `2222` (Azaiah) and prints that it is doing so. Production refuses to start without real `FRED_PIN`, `AZAIAH_PIN` and `AUTH_SECRET`.

---

## 2. What to build

`docs/PRODUCT-SPEC.md` is the full list. The short version:

1. **Home** — what needs me right now (different for Fred and Azaiah), the "Ready to post" shelves split 16:9 and 9:16, pipeline counts, next scheduled posts, latest activity.
2. **Beats** — the heart. Fred drops a beat (WAV/MP3, optional tagged version, optional stems zip, cover), with title, BPM, key, genres, moods and a note on the vibe he wants. Each beat has a page with a waveform player, the pipeline, files by slot, visuals, posts, links, comments and its own history.
3. **Visuals queue** — Azaiah's inbox: beats waiting for a visual, one tap to claim, download the beat, upload the 16:9 and 9:16 finals back onto the beat.
4. **Ready to post** — every approved visual with its caption, hashtags and per-platform checklist. Copy caption, download the right file, mark posted with the live URL.
5. **Calendar** — scheduled and posted, Upcoming / History.
6. **Links** — the label's link hub: socials, music platforms, stores, distribution, admin. Fred adds them; anyone copies them. Per-beat links too.
7. **Tracker** — tasks (auto-created by the pipeline, plus manual), per person, and the work log: who did what, when, how many beats and visuals this week and this month.
8. **Releases** — group beats into volumes/tapes (Vol. 1 exists as a cover in `brand/`).
9. **Ideas**, **Brand kit**, **Activity**, **Trash**, global **Search**, **Guide** tours, PWA install.

### The beat pipeline

`uploaded → in_visuals → visuals_ready → approved → scheduled → posted`

- Fred uploads a beat → status `uploaded`, a task "Make visuals for <beat>" is created for Azaiah (`auto_key = visuals:<beat id>`).
- Azaiah claims it → `in_visuals`.
- When the beat has a current `visual_16x9` **and** a current `visual_9x16` → `visuals_ready`, Azaiah's task closes, a task "Review visuals for <beat>" opens for Fred.
- Fred approves → `approved`, and one planned post per platform is created from `settings.platforms`, each pointed at the file with the matching aspect. Fred can instead ask for changes with a comment → back to `in_visuals`, Azaiah's task reopens.
- Any post gets a date → `scheduled`. All non-skipped posts marked posted → `posted`.
- Either person can move a beat manually. Automatic moves never fight a manual one.
- New upload into a slot that already has a file makes a new version (`version + 1`, old one `is_current = false`, still downloadable).

---

## 3. Design

Read `docs/DESIGN-DIRECTION.md` and look at every image in `brand/` before you style anything. In one line: **a late-night, red-neon, luxury listening room. Black, one red, white outline type. Sexy and expensive, never loud.**

Hard rules:

- No emoji anywhere. Icons are lucide, 1.5px stroke.
- Use the real logo files from `brand/`. Never redraw or regenerate the logo or the figure. The full logo includes a nude line-art figure: use the full logo on the login screen and Brand kit only; everywhere else (header, favicon, PWA icon, OG image, empty states) use the wordmark or an "ST" monogram set in the display face.
- Custom scrollbars in brand colours (thin, red thumb on near-black track, brighter on hover) on the page and every scroll area. Never the default grey.
- Text inside every button, pill, badge and chip is centred exactly, horizontally and vertically, with even padding. Check each one.
- Motion is subtle: slow neon line that draws and breathes, soft glow on hover, waveform that fills as it plays. Respect `prefers-reduced-motion`.
- Mobile first. Fred uploads from his phone as often as his laptop. Test at 375, 768, 1280 and 1920.
- `noindex` everywhere (meta, `robots.txt`, `X-Robots-Tag` header), as in Candy Shop's `netlify.toml`.

---

## 4. Quality bar

- TypeScript strict. `npm run build` = `tsc --noEmit && vite build`, zero errors, zero warnings you introduced.
- **Unit tests (vitest)**: auth tokens and PIN check, pipeline transitions (every rule in section 2, including manual overrides and "ask for changes"), op idempotency, file versioning, post creation on approval, chunk planning for uploads, link URL validation. Database tests run against PGlite with the real migrations.
- **End-to-end (Playwright)** at 375 / 768 / 1280 / 1920 against `npm run local`: the full story — Fred signs in and uploads a beat; Azaiah signs in, sees it, claims it, downloads it, uploads both visuals; Fred approves; a post is scheduled, then marked posted with a URL; the link hub add/edit/copy; trash and restore; search; wrong PIN; expired token. Screenshot every section at every width and look at them. No horizontal scroll, no clipped text, no overlapping elements.
- Large files: prove a 300 MB video uploads in parts, survives a dropped connection mid-upload (resume), and downloads intact (compare hashes) in local mode.
- Audio: WAV and MP3 play in the waveform player, peaks are computed in the browser once and saved, seeking works, only one player plays at a time.
- Accessibility: keyboard reachable everything, visible focus ring in brand red, labels on inputs, contrast AA on body text (check the red on black for small text; use the lighter red or white where it fails).
- Security: no secret in the bundle (grep `dist/` for `DATABASE_URL`, `SUPABASE_SECRET`, `sb_secret`, `PIN`, `AUTH_SECRET` before you finish), rate-limit PIN attempts, constant-time comparisons, every API route except login checks the token, signed download URLs expire in minutes, uploaded file names are sanitised, links are validated as `http(s)` before they render as anchors.
- No placeholder text, lorem, fake beats or invented links ship. The only seed data is the two members and the platform list. Empty states are designed, with one clear action each.

---

## 5. What I will do myself (do not ask me for these values in chat)

I add secrets by hand. Never ask me to paste a password, key or PIN into the conversation, and never print one.

- `.env.local` on this laptop and the same names in Netlify → Site configuration → Environment variables. `.env.example` lists them.
- Supabase: run the migrations, turn on login for `saxtrap_app` with a password I choose, and create the portal's own secret API key (`docs/SUPABASE-SETUP.md`).
- Netlify: create the site from the GitHub repo.

Build and test everything in local mode first so none of that blocks you. Then tell me exactly what to click.

---

## 6. Git

- Commit in small, named steps on `main`. First commit: the scaffold plus these docs.
- `.gitignore` is already here. Never commit `.env*` (except `.env.example`), `.data/`, media files, or anything from `brand/_source/`.
- Push to `origin main` when the build and all tests pass. Tell me before you force-push anything (you should never need to).

---

## 7. When you are done, give me

1. What you built, section by section, and anything in the spec you changed or skipped, with the reason.
2. Test results: unit count, e2e count, the widths tested, and where the screenshots are.
3. The exact Netlify settings (build command, publish folder, Node version) and the full list of environment variable **names** to add.
4. Any new migration files I need to run, in order.
5. Proof that the secret key is used for Storage on the one bucket only (the test name and result).
6. A short "how Fred uses it" and "how Azaiah uses it" (five steps each) that I can send to Fred as is. Do not mention AI or Claude in it.
7. Anything you are unsure about.

Start by reading the five things listed at the top, then show me a short build plan (sections, data flow, file list) before you write code.
