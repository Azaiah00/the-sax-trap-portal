# The Sax Trap Portal: design direction

## The feeling

A private listening room at 2 a.m. Black walls, one red neon sign, leather, smoke, a saxophone on a stand. Slow, confident, expensive. Trap low end with a smooth sax line on top. It should feel like the place the music was made for, and still be a fast tool for two people who use it every day.

Open these before designing:

- `brand/sax-trap-logo-black.jpg` — the real logo: red line-art figure and the white outlined, condensed "THE SAX TRAP" wordmark on black.
- `brand/sax-trap-logo-transparent.png`, `brand/sax-trap-wordmark-transparent.png` — cut-outs for use on dark backgrounds.
- `brand/the-sax-trap-vol-1-cover.jpg` — the Vol. 1 cover.
- `brand/look-reference-1.jpg` to `-4.jpg` — frames from the "Come Through" visualizer: red neon line art moving on black. This is the motion language.

## Colour

Sampled from the logo. One red does all the work.

| Token | Hex | Use |
|---|---|---|
| `--ink` | `#090909` | Page background (the logo's own black) |
| `--ink-2` | `#111112` | Cards, rails |
| `--ink-3` | `#1A1A1C` | Raised surfaces, inputs |
| `--line` | `#2A2A2D` | Hairlines, borders |
| `--red` | `#E53128` | The brand red: primary actions, active state, neon lines |
| `--red-hot` | `#FF4A3D` | Hover, glow core, small red text that must pass contrast |
| `--red-deep` | `#7A1410` | Pressed, deep glow, gradients into black |
| `--bone` | `#F4EFE9` | Primary text, outlined type stroke |
| `--smoke` | `#A6A09A` | Secondary text |
| `--ash` | `#6B6661` | Muted text, disabled |

Status colours stay inside the family: waiting = bone outline, in progress = red outline, ready = solid red, posted = bone solid on black. Use a quiet green (`#6FCF97`) only for "posted / done" ticks if red reads as an error there, and a quiet amber (`#E0A84A`) only for "changes requested". No other hues.

Neon glow recipe: the line itself in `--red-hot`, then `drop-shadow(0 0 6px rgba(229,49,40,.75)) drop-shadow(0 0 22px rgba(229,49,40,.35))`. Use glow on a few things per screen (active nav item, the play head, the primary button on hover), never on everything.

## Type

- **Display**: a tall condensed sans to echo the wordmark. Use `Anton` (already used in Candy Shop, via @fontsource) or `Bebas Neue`. Page titles and big numbers in uppercase with generous tracking. For hero moments set it as outline type: transparent fill, `-webkit-text-stroke: 1.5px var(--bone)`, like the logo.
- **Text**: `Inter` for everything readable.
- **Data**: a mono (`JetBrains Mono`) for BPM, key, time codes, file sizes.
- Never fake the logo with a font. The logo is the image file.

## Texture and motion

- Background: near-black with a very soft red radial bloom low on the page and fine film grain (a tiny tiled noise PNG at 3 to 4 percent). No busy patterns.
- A single continuous red line is the recurring device: it draws itself under section titles, traces the edge of the active card, and becomes the waveform. Think one unbroken neon tube.
- Waveform: thin bone bars; the played part turns red with glow; the play head is a bright red hairline.
- Login screen: the full logo centred, the neon line drawing in once, a slow "breathing" glow (4 to 6 s), PIN pad below. Very little else.
- Hover and press: 150 to 200 ms. Page transitions: quick fade and 8px rise. Nothing bounces.
- Honour `prefers-reduced-motion`: lines appear drawn, glow is static.

## Components

- Cards: `--ink-2`, 1px `--line` border, 14px radius. Active or selected: red border with glow.
- Buttons: primary = solid red, black text weight 600; secondary = bone outline; quiet = text only. Height 44px minimum on touch. Label exactly centred both ways.
- Pills and badges: uppercase mono or display, 11 to 12px, exactly centred, even padding.
- Inputs: `--ink-3`, bone text, red focus ring 2px.
- Scrollbars: 8px, track `--ink`, thumb `--red-deep`, thumb hover `--red`, rounded. Style both WebKit and `scrollbar-color`.
- Selection colour: red background, black text.
- Icons: lucide, 1.5px stroke, bone; red when active. No emoji, ever.
- Empty states: one outlined display line, one sentence, one button. Optionally a small neon line drawing of a sax made by you as an SVG stroke (simple, original; do not copy the logo figure).

## Logo use

- Full logo (with the figure): login screen and Brand kit only.
- Wordmark only: header, loading screen.
- "ST" monogram in the display face, outlined, on black: favicon, PWA icons, apple-touch icon.
- OG/share image: wordmark on black with one neon line. The site is `noindex`, but links pasted in chats still unfurl.

## Layout

- Desktop: 240px left rail, content max width 1320px, 24px gutters.
- Phone: bottom tab bar, sheets slide up from the bottom, primary action reachable with a thumb.
- Media first: covers and video thumbnails large; 9:16 thumbnails are shown as 9:16, never cropped to a square.
