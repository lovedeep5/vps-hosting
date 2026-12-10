---
paths:
  - "style-guide-v4.html"
  - "tools/build-world.py"
  - "vendor/world.js"
  - "**/*globe*"
  - "**/*map*"
---
# Particle globe (hero on Instances and Login)

## Map data (non-negotiable)
- India must show its official boundary. Data: Natural Earth 10m admin-0 **India point of view** (`ne_10m_admin_0_countries_ind.geojson`, nvkelso/natural-earth-vector, public domain). Never swap in world-atlas or any default map.
- Map data is built by `tools/build-world.py <src.geojson> vendor/world.js 0.15 0.4 0.05 apps/web/src/components/globe/world-data.js` (simplify tol °, min island area °², quantum °; last arg writes the app's ES module copy). Always regenerate both.
- The app's renderer is `apps/web/src/components/globe/engine.js` (plain JS, ported from the style guide; `createGlobe(canvas,{reduce}) -> {start,stop,destroy}`), wrapped by `particle-globe.tsx`. Change both copies together while the style guide is still in use. Topology-aware: shared borders stored once, delta + zigzag + base64 varints. Decoder lives in `loadGeo()`.
- Keep it local and small: no topojson/d3 at runtime, no fetch (breaks on file://).

## Renderer
- Own canvas 2D renderer, no 3D library. Particles splat into an additive float light buffer (bilinear sub-pixel), tone mapped to transparent pixels; buffer scale q = min(dpr, 1.5). Light theme draws the same buffer as dark ink (×.36, alpha ×3.6).
- Dots only, no lines, varied sizes. Land ≈10.8k dots on a 1° grid (tagged by country), borders/coasts ≈15.3k dots every .6°, ocean 2.4k drifting dots, dust shell 1.7k. ~30k splats/frame; halve border dots first if it stutters.
- Orthographic projection; far side shows faintly. Light from upper left, bright rim crescent lower left.

## Behaviour (approved, keep)
- Idle spin .07 rad/s; eases to a stop on hover, resumes over ~2.4s.
- Hover: country under cursor turns yellow + name label; particles part around the cursor on a slow elastic spring (stiffness 1.2, damping 1.35, ~4–5s to open), gently enough that the country stays readable.
- Drag rotates with inertia (tilt clamped -.6….9). Click: burst (spring 100/8) + shock ring + a flight to the clicked spot.
- Flights chain city to city (each leaves from the last landing): particle stream with yellow head, scattered trail, dotted route ghost, landing ripple. Max 5, duration 2.6 + 1.4×angle s.
- Cities: NYC SFO TOR GRU LON FRA JNB DXB BOM SIN TYO SYD.
- Entrance: own spring (45/12) inside the frame loop, replayed on every restart.
