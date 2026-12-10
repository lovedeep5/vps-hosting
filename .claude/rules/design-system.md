---
paths:
  - "**/*.html"
  - "**/*.css"
  - "**/*.tsx"
  - "**/*.jsx"
  - "apps/web/**"
---
# Design system (motion.dev style)

Reference implementation: `style-guide-v4.html`. Match it; don't invent new patterns without asking.

## Tokens (CSS variables on :root)
| Token | Dark | Light | Use |
|---|---|---|---|
| `--ink` | #080808 | oklch(.975 .004 96) | page background |
| `--paper` | oklch(.94 .008 96) | oklch(.17 .01 148) | main text |
| `--raised` / `--raised2` | oklch(.18/.21 .012 148) | oklch(.95/.915 …) | hover rows, meter tracks |
| `--line` | oklch(.31 .012 148) | oklch(.875 .008 96) | 1px hairlines |
| `--muted` | oklch(.69 .012 148) | oklch(.5 .012 148) | secondary text, labels |
| `--yellow` | oklch(.88 .18 96) | same | primary action fill, nav pill |
| `--rind` `--watermelon` `--blueberry` `--dragonfruit` | .76 .15 155 / .67 .22 26 / .68 .18 255 / .72 .2 345 | same | status fills, app glyphs |
| `--on` / `--on2` | #080808 / paper | same in both | text on yellow and fruit fills / light text on `--on` |
| `--accent` `--ok` `--warn` `--bad` `--info` | = yellow/rind/yellow/watermelon/blueberry | darkened (L≈.5–.55, AA on light bg) | accents used **as text or lines** (tags, focus ring, tab underline, chart lines) |

Rules:
- Never hardcode colours; use tokens. Text on yellow/fruit is always `var(--on)`, never `--ink` (ink flips in light mode).
- Fruit as a **fill** uses `--rind` etc.; fruit as **text/line** uses `--ok/--warn/--bad/--info`.
- "Inverse" blocks (selected plan, pressed segment, toast, `.btn.w`) use `background:var(--paper);color:var(--ink)` and flip naturally.
- Charts read colours via `css('--accent')` etc. and are redrawn on theme change.

### In the Next app (`apps/web/src/app/globals.css`)
- Same tokens, except where shadcn owns the name: style-guide `--muted` is **`--dim`** (`text-dim`), `--accent` is **`--highlight`** (`text-highlight`), `--raised2` is `--raised-2`. shadcn vars (`--background`, `--primary`, `--muted`…) are mapped onto our tokens; `--radius` is 0.
- Tailwind colours: `bg-ink text-paper border-line text-dim bg-yellow text-on text-ok/warn/bad/info bg-rind…`. Utilities: `caps` (mono uppercase), `label` (caps + dim), `px-gut`.
- Buttons: `Button` / `buttonVariants({variant: primary|ghost|inverse|dark|icon, size: default|sm|icon})`; use `buttonVariants` on `<Link>`.
- Hairline grids: `Cells` component. Status tags: `StatusTag` + `describe(instance)` in `components/dashboard/status.tsx`.
- Light theme toggles via `data-theme` and the `light:` / `dark:` variants.

## Themes
- `html[data-theme=light|dark]`, set by an inline script in `<head>` before CSS: saved choice (`localStorage.theme`) else `prefers-color-scheme`. Follow system changes until the user picks.
- Toggle: sun/moon icon button in the nav; switch with a View Transition circle reveal from the click point (550ms), instant when reduced motion.
- Canvas/JS-drawn visuals must read the theme and fire on the `themechange` event.

## Type and shape
- Sans: TASA Orbiter (headings 700, letter-spacing -.02em). Mono: Geist Mono for labels, nav, buttons, tags, table heads: UPPERCASE, 11px, letter-spacing .12em.
- Square corners everywhere (radius 0). 1px hairline grids (`.cells`), no shadows, no gradients on surfaces.
- Buttons 48px tall (`.sm` 36px). Primary = yellow fill; ghost = hairline border.
- Status tags: outlined, mono, coloured square for ok/bad.
- When porting to Tailwind/shadcn: map these tokens into the theme, set radius to 0, drop default shadows.

## Copy voice
Short, plain, confident sentences ("Three apps running. One needs a look."). No exclamation marks, no emoji, no hype words.

## Verify UI changes
- App: `pnpm build && pnpm start -p 3100`, then headless Edge with `--force-prefers-reduced-motion` (entrances jump to final state via `[data-reveal]`) and a separate `--user-data-dir`. Seed `localStorage.theme` / `localStorage['mock-scenario']` through a temporary same-origin page in `public/` (prod only serves public files present at build), and delete it afterwards. Headless windows can't go below ~500px: check mobile inside a 390px iframe.
- Check normal, empty, error and slow (loading) states, both themes, and mobile.
- Headless Edge: `msedge --headless=new --disable-gpu --virtual-time-budget=8000 --window-size=1440,900 --screenshot=out.png "file:///D:/Projects/TEST/style-guide-v4.html?static#instances"`. `?static` forces reduced motion (headless barely runs rAF, so animations look frozen otherwise).
- Check both themes (test copy with `dataset.theme='light'`), check console with `--enable-logging=stderr`, and test offline with `--host-resolver-rules="MAP * ~NOTFOUND"`.
- Write temp test copies to the scratchpad, never into the project.
