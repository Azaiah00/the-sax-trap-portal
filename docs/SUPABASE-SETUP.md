# Supabase setup for The Sax Trap Portal (database and files)

## How our Supabase is set up (checked Dec 29, 2026)

- Two organizations. **"hello@realestateadvancement.com's Org"** is on the **Pro plan with one project**. "The2TiteXperience" is on the Free plan with two projects (not used here).
- The Pro org's one project is **Real Advancement Hub Project**
  - ref `rfddbbogqgcbstcmhepo`, URL `https://rfddbbogqgcbstcmhepo.supabase.co`
  - region us-east-2 (Ohio), Nano compute, healthy, daily backups
- Every app lives inside that one project instead of getting its own project:
  - **Own schema per app**: `bng` (BNG Remodel CRM) and `finance`.
  - **Prefixed tables in `public`** for older apps: `couture_instagram_*`, `mv_*` (media vault), `salon_hub_*`, dialer, leads, smart profiles and so on (49 tables).
  - **Own storage bucket per app**: `bareroots-portal`, `bng-log-images`, `bng-contact-media`, `media-vault`.
  - Data API exposes 4 schemas. Supabase Auth (email) is on, with an allow-list table for BNG.
- Usage this billing cycle was under 1 percent of every Pro allowance (storage 0.9 of 100 GB, egress 1 of 250 GB).

Why it saves money: the plan fee is paid once per organization, but every extra **project** adds its own compute charge each month. A new schema inside the existing project adds none.

## What the Sax Trap portal adds

Everything is on Supabase. No Cloudflare.

- One new schema: `saxtrap` (13 tables).
- One new database role: `saxtrap_app`. It can use the `saxtrap` schema and nothing else. All of the portal's database work runs as this role.
- One new private storage bucket: `saxtrap-portal` (5 GB per file, no policies), the same pattern as `bareroots-portal`. Beats, visuals, covers and thumbnails live here.
- One new secret API key, used by the portal's server only to hand out signed upload and download links for that bucket.
- The `saxtrap` schema is **not** added to the Data API's exposed schemas. It does not need to be.
- Nothing that exists today is changed.

Two things to know about sharing:

- Storage room and monthly transfer are shared by every app in the org (100 GB of files, 250 GB of transfer on Pro). A beat with its WAV and both visuals is roughly 0.5 GB. The portal shows how much The Sax Trap is using.
- A Supabase secret key can reach the whole project, not just one bucket. The build keeps it on the server, locked to the one bucket in code, and it is a separate key so it can be revoked without touching the other apps.

## Steps

### 1. Run the migration

Supabase dashboard → Real Advancement Hub Project → SQL Editor → paste all of `supabase/migrations/0001_saxtrap_init.sql` → Run. It is safe to run twice.

Check: Table Editor → schema picker → `saxtrap` shows 13 tables; `members` has two rows. Storage → a private bucket named `saxtrap-portal` exists.

### 2. Turn on login for the app role (you do this yourself; it sets a password)

Make a long random password (40+ characters, letters and digits only so it needs no URL-encoding). In the SQL Editor run this one line with your password in place of the placeholder, then clear the editor:

```sql
alter role saxtrap_app with login password 'PUT-YOUR-LONG-RANDOM-PASSWORD-HERE';
```

Do not save that query, and do not paste the password into any chat.

### 3. Build the connection string

Dashboard → Connect → **Transaction pooler**. Copy the host it shows (it looks like `aws-<n>-us-east-2.pooler.supabase.com`, port `6543`). Then build:

```
postgresql://saxtrap_app.rfddbbogqgcbstcmhepo:<your password>@<pooler host>:6543/postgres
```

The username is the role name, a dot, then the project ref. Put the finished string in:

- `.env.local` in this folder as `DATABASE_URL=...`
- Netlify → Site configuration → Environment variables → `DATABASE_URL`

### 4. Create the portal's secret key

Dashboard → Project Settings → API Keys → create a new **secret key** and name it `sax-trap-portal`. Copy it once and put it in:

- `.env.local` as `SUPABASE_SECRET_KEY=...`
- Netlify → Environment variables → `SUPABASE_SECRET_KEY`

Also set `SUPABASE_URL=https://rfddbbogqgcbstcmhepo.supabase.co` and `STORAGE_BUCKET=saxtrap-portal` in both places. Never put this key in a chat, a commit or a variable that starts with `VITE_`. To cut the portal off later, delete this one key.

While you are in Storage → Settings, check that the global file size limit is at least 5 GB (the existing `bareroots-portal` bucket already uses 5 GB, so it should be).

### 5. Later migrations

Any new file in `supabase/migrations/` gets pasted into the SQL Editor in number order. Each must stay inside the `saxtrap` schema.

## If you ever need to undo it

Only do this if you mean it; it deletes all Sax Trap portal data. First empty and delete the `saxtrap-portal` bucket in the dashboard (Storage), and delete the `sax-trap-portal` secret key. Then:

```sql
drop schema saxtrap cascade;
drop role saxtrap_app;
```

Nothing belonging to the other apps is touched.

## Changing the app role's password later

Run the step 2 line again with a new password, update `DATABASE_URL` in both places, redeploy. If the pooler still refuses the new password for a few minutes, wait and retry; it caches credentials briefly.
