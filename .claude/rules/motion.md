---
paths:
  - "**/*.html"
  - "**/*.css"
  - "**/*.tsx"
  - "**/*.jsx"
  - "apps/web/**"
---
# Motion

Library: Motion (style guide: v12 in `vendor/motion.js`, global `Motion`; app: v15 via `motion/react`). For API questions use the `motion` skill / Motion MCP.

## Feel
The owner wants motion **slow, soft and elastic**, never snappy or busy. When in doubt, slower. Ask before adding new motion to a screen.

## Approved values
| What | Value |
|---|---|
| Nav pill, tab underline (layout moves) | spring stiffness 420, damping 34 |
| Press feedback | scale .97 spring 600/30, release spring 500/20 |
| Page entrance | opacity + y 24→0, .7s, ease [.16,1,.3,1], stagger .07; grid cells y 16→0, .55s, stagger .05 after .2s |
| Count-up numbers | 1.2s, delay .3, ease [.16,1,.3,1] |
| Chart line draw | stroke-dashoffset, 1.4s, ease [.65,0,.35,1], fill fades in after |
| Theme switch | View Transition circle reveal, 550ms, cubic-bezier(.65,0,.35,1) |
| Toast | spring in, out .25s |

## In the Next app
- Use the helpers in `apps/web/src/components/motion`: `Reveal` (entrance, `index` staggers), `CellReveal`, `CountUp`, `EASE_OUT`, `EASE_IN_OUT`. Nav pill = `motion` `layoutId` with spring 420/34.
- Every entrance element gets `data-reveal` so reduced motion shows the final state (CSS in globals.css). `MotionConfig reducedMotion="user"` is set app-wide.
- Never call `Math.random()` / `Date.now()` during render (Next cache components blocks prerender): use effects, event handlers, or `useNow()`.

## Rules
- Always respect `prefers-reduced-motion` (and `?static`): final state, no movement.
- Animate transform/opacity only; no layout-thrashing properties.
- Never let a restart depend on Motion re-tweening a plain object it already animated (Motion caches the last value and skips). Self-driven loops (canvas) run their own springs.
- Canvas loops: schedule the next frame first and wrap the frame in try/catch; pause on `visibilitychange` hidden and when the section is not shown.
