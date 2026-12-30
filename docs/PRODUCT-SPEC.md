# The Sax Trap Portal: product spec

## Who uses it

| Person | Role id | What they do here |
|---|---|---|
| Fred | `fred` | Everything. Uploads beats, makes and reviews visuals, keeps the links, writes captions, schedules and posts. |
| Azaiah | `azaiah` | Everything. Uploads beats, makes and reviews visuals, keeps the links, writes captions, schedules and posts. |

Fred and Azaiah are equal partners and share all of the work. Nothing is tied to a person: either can upload a beat, claim it for visuals, deliver visuals, approve them, add links, schedule and post. Home shows both the same list. A new beat starts unclaimed and belongs to whoever claims it. When visuals are delivered, the review task goes to the other partner, though either may approve. Each signs in with his own PIN, so every action is logged under the right name.

## Navigation

Desktop: left rail. Phone: bottom bar with Home, Beats, Queue, Post, More. A global search (beats, links, ideas, files) and an upload button are always reachable.

Sections: Home, Beats, Visuals queue, Ready to post, Calendar, Links, Tracker, Releases, Ideas, Brand kit, Activity, Trash.

## Home

- Greeting by name and a single line saying what is waiting ("3 beats need visuals", "2 visuals need your review").
- **Needs you**: the same list for both. Unclaimed beats in `uploaded`, beats sent back for changes (shown to whoever claimed them first), beats in `visuals_ready` waiting for review, approved beats with no schedule, and posts due today or overdue. Your own items sort first, then open ones.
- **Ready to post**: two shelves, 16:9 and 9:16, newest first. Each card: thumbnail, beat title, platforms still to post, download, copy caption.
- **Pipeline**: six counters, one per status, each a link into Beats filtered to that status.
- **This week**: beats uploaded, visuals delivered, posts published, per person.
- **Coming up**: next five scheduled posts.
- **Latest**: last ten activity lines.

## Beats

List view with cover, title, BPM, key, moods, status pill, who has it, age. Filters: status, release, mood, genre, "mine". Sort: newest, title, BPM. Grid and list toggle.

### Add a beat (must be fast on a phone)

1. Pick or drop the audio file. Title is prefilled from the file name (cleaned up), editable.
2. Optional in the same sheet: BPM, key, genres, moods, vibe note for the visual, release, cover image, tagged version, stems zip.
3. Upload starts immediately and continues while he fills in the rest. Several beats can be dropped at once; each becomes its own beat.
4. BPM is suggested by analysing the audio in the browser when the field is empty. It is a suggestion he can accept or change, labelled as an estimate.

File slots on a beat: `beat_audio` (required), `beat_tagged`, `stems`, `cover`, `reference` (anything worth looking at for the visual), `visual_16x9`, `visual_9x16`, `clip` (extra cut-downs), `thumbnail`, `other`.

Accepted: audio (wav, mp3, m4a, flac, aiff), video (mp4, mov, webm), images (jpg, png, webp), archives (zip). Up to 5 GB per file; uploads are chunked and resumable.

### Beat page

- Header: cover, title, BPM, key, moods, status pipeline as six steps (click to move), who has it.
- Player: waveform, play/pause, seek, time. Space bar toggles.
- **Vibe note** for whoever makes the visual.
- **Files** grouped by slot, each with version history, download, replace, delete.
- **Visuals**: the 16:9 and 9:16 players side by side (stacked on phones), version picker, "Approve" and "Ask for changes" for either partner.
- **Posts**: one row per platform with file, caption, hashtags, scheduled date, status, live URL. "Copy caption", "Download file", "Mark posted".
- **Links** for this beat (store page, streaming links once released).
- **Comments** thread. A comment can carry a timestamp of the audio or video ("0:42 the drop") that seeks the player when tapped.
- **History**: this beat's activity.
- "Download everything" as one zip (client-side zip, as in Candy Shop).

## Visuals queue

Three columns (tabs on phones): **Waiting** (`uploaded`), **In progress** (`in_visuals`, claimed by me first), **Changes requested**. Each card: cover, title, BPM, key, moods, the vibe note, age, "Claim", "Download beat". Dropping a video on a card uploads it to that beat; the app reads its dimensions and puts it in the 16:9 or 9:16 slot by itself, and asks only if the aspect is neither.

## Ready to post

Every beat in `approved`, `scheduled` or partly posted. For each: both visuals, the caption editor (one base caption, optional per-platform override, hashtags, character count against each platform's limit), platform checklist, schedule date/time per platform, "Mark posted" with URL. Filter by platform and by "not posted yet". Captions follow our rule: calls to action say "message us", no keyword-DM prompts.

Posting itself is done by hand on each platform for now. The portal's job is that the right file, caption and link are one tap away, and that nothing gets forgotten. Leave a clean seam (`server/publishers/`) so a scheduler such as Metricool can be wired in later, but do not build it now.

## Calendar

Month and agenda views. Tabs: Upcoming, History. Items are scheduled and posted posts, plus release dates. Drag to reschedule on desktop. Times shown in the viewer's time zone, stored in UTC.

## Links

The label's link hub. Either partner adds and maintains every link attached to The Sax Trap.

- Categories: Social, Music platforms, Stores, Distribution, Admin, Other.
- A link: platform (pick from a list with icons, or type your own), label, URL, handle, note, order.
- Suggested platform list for the picker: Instagram, TikTok, YouTube, Facebook, X, Threads, SoundCloud, Spotify, Apple Music, YouTube Music, Amazon Music, Tidal, Audiomack, Bandcamp, BeatStars, Airbit, Traktrain, Linktree, Website, Email. This is only a picker. Do not pre-create any link; the hub starts empty with a clear "Add the first link" state.
- Actions: copy URL, copy handle, open, edit, reorder (drag), delete. "Copy all" gives a clean text block for bios and video descriptions.
- A note field must never be used for passwords; say so under the field.
- URLs are validated and normalised (`https://` added when missing).

## Tracker

- **Tasks**: To do, Doing, Done. Auto tasks from the pipeline plus manual ones (title, note, assignee, due date, optional beat). "Mine" filter on by default.
- **Work log**: per week and per month: beats uploaded, visuals delivered, posts published, by person, with the list behind each number. Export CSV.
- **Turnaround**: average time from upload to visuals ready, and from approved to posted.

## Releases

Volumes, tapes, packs, singles. Title, kind, cover, date, notes, the beats in it (ordered), status. A release page shows its beats and how many are posted.

## Ideas

Quick notes from either person: title, body, tags, status, optional beat. Comments.

## Brand kit

Logo files to download, colours with copy-hex, type, the look references, a "Storage used by The Sax Trap" meter (our Supabase storage is shared with our other apps), and the content rules: use the real logo lettering; the full logo with the figure only where it suits; visuals stay sensual, never explicit; CTAs say "message us".

## Activity

Everything, newest first, filter by person, section and type. "New since you were last here" divider per section (uses `saxtrap.seen`).

## Trash

Deleted beats, files, links, tasks, ideas, posts. Restore or delete forever. Auto-purge after 30 days, which also removes the files from storage and frees the space.

## Notifications

In-app only for now: unread dots on sections, "new" badges on items the other person added since your last visit. No email or push in v1.

## PWA

Installable, app icon uses the "ST" monogram, offline shell loads and says clearly when it is offline. Uploads resume when the connection returns.

## Out of scope for v1

Public pages, selling beats, licences, automatic posting to platforms, analytics from platforms, more than two users.
