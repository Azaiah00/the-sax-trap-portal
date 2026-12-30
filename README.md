# The Sax Trap Portal

A private workspace for the two partners behind The Sax Trap. It tracks every beat from "uploaded" to "posted everywhere" and keeps the files, captions and links ready for each platform.

Not a public site. It is closed to search engines and opens only with a PIN.

## What is in it

| Section | What it does |
|---|---|
| Home | What needs doing, what is ready to post, the pipeline counts, this week's work, latest activity |
| Beats | Every beat with its audio, visuals, files, posts, comments and history |
| Visuals queue | Beats waiting for 16:9 and 9:16 visuals. Claim, download, drop the videos back |
| Ready to post | Per platform: the right file, the caption, a date, and "mark posted" with the live link |
| Calendar | Scheduled posts, what went out, release dates |
| Links | Every label link, grouped, copy one or all |
| Tracker | Tasks, a work log per person, and turnaround times |
| Releases, Ideas, Brand kit, Activity, Trash | Volumes and packs, quick notes, logo files and colours, the full log, 30-day trash |

Pipeline: `uploaded > in_visuals > visuals_ready > approved > scheduled > posted`.

## Stack

- Vite, React and TypeScript in `src/`
- One Netlify Function (`netlify/functions/api.mts`) that routes `/api/*` into `server/`
- Supabase Postgres, schema `saxtrap` only, through `DATABASE_URL` as the `saxtrap_app` role
- Supabase Storage, private bucket `saxtrap-portal` only, resumable uploads in 6 MB parts
- Locally: PGlite and files on disk under `.data/`, running the same migrations

## Run it locally

Needs Node 20 or newer.

```
npm install
```

Create `.env.local` (never committed) with `FRED_PIN`, `AZAIAH_PIN` and `AUTH_SECRET`. Leave `DATABASE_URL` and the Supabase values out to stay in local mode. See `.env.example` for every name.

```
npm run local
```

Then open http://localhost:8787. For work on the screens with hot reload, run `npm run serve` in one terminal and `npm run dev` in another.

## Tests

```
npm test
npm run e2e
```

- `npm test`: unit tests for sign-in, pipeline rules, the API against a real local database, the screen logic, and a guard that fails if server code touches any bucket or table call outside the rules.
- `npm run e2e`: builds the app, makes small test media with ffmpeg, then drives Chrome through the whole story (two sign-ins, a beat from upload to posted, a 300 MB upload that survives a dropped connection) and photographs every screen at 375, 768, 1280 and 1920 wide into `e2e/screenshots/`.

The e2e run needs Google Chrome and `ffmpeg`. If ffmpeg is not on the PATH that Node sees, set `FFMPEG` to its full path.

## Deploy (Netlify)

Build settings come from `netlify.toml`: build command `npm run build`, publish directory `dist`, functions directory `netlify/functions`, Node 22.

Environment variables to set in Netlify (names only, values are never stored in this repo):

`FRED_PIN`, `AZAIAH_PIN`, `AUTH_SECRET`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `STORAGE_BUCKET`, `STORAGE_WARN_GB`

Database setup is in `docs/SUPABASE-SETUP.md`. Run the files in `supabase/migrations/` in number order. Each one is safe to run twice and touches only the `saxtrap` schema.

## Rules this code keeps

- All database work goes through `DATABASE_URL`. No table is ever read through the Supabase client or the Data API.
- The Supabase secret key exists only in `server/storage/supabase.ts` and only ever addresses the one bucket.
- No secret reaches the browser bundle, a URL or a log line.
- Nothing is deleted outright: it goes to Trash for 30 days first.

## Layout

```
src/         the browser app (sections, components, lib)
server/      API handler, operations, database and storage adapters
shared/      types and pipeline rules used by both sides
supabase/    numbered SQL migrations
tests/       unit tests
e2e/         browser tests and screenshots
brand/       logo source files
docs/        product spec, design direction, Supabase setup
```
