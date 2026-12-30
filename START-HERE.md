# The Sax Trap Portal: start here

Private workspace for The Sax Trap. Fred uploads beats and label links. Azaiah grabs the beats, makes the visuals and puts them back. The portal tracks the work and keeps everything ready to post.

Repo: https://github.com/Azaiah00/the-sax-trap-portal

## What is in this folder

| File | What it is |
|---|---|
| `KICKOFF-PROMPT.txt` | The short message to paste into Claude Code |
| `CLAUDE_CODE_PROMPT.md` | The full build prompt Claude Code reads |
| `docs/PRODUCT-SPEC.md` | Every screen and rule |
| `docs/DESIGN-DIRECTION.md` | The look: colours, type, motion, logo rules |
| `docs/SUPABASE-SETUP.md` | How our Supabase is set up and the four setup steps |
| `supabase/migrations/0001_saxtrap_init.sql` | The database schema and the storage bucket (tested) |
| `.env.example` | The names of every secret the site needs |
| `brand/` | Real logo, wordmark, Vol. 1 cover, look references |

## Start the build

1. Open this folder in Cursor.
2. Open Claude Code in this folder.
3. Paste the contents of `KICKOFF-PROMPT.txt`.

Claude Code builds and tests everything on this laptop first, with a built-in database and local file storage, so it does not need any password to start.

## Your part (when the build is ready to go live)

Everything runs on Supabase. There is no Cloudflare step.

1. **Supabase**: follow `docs/SUPABASE-SETUP.md` (run the SQL, set the app role's password, build `DATABASE_URL`, create the portal's secret key).
2. **Secrets**: copy `.env.example` to `.env.local` and fill it in. Add the same names in Netlify.
3. **Netlify**: Add new site → Import from GitHub → `Azaiah00/the-sax-trap-portal`.
4. Give Fred his PIN in person or by phone, not in a group chat.
