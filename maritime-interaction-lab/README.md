# Maritime Interaction Lab

Experiments in interaction primitives for maritime intelligence that avoid dashboards, cards, tabs and dropdowns.

- **[CONCEPTS.md](CONCEPTS.md)** describes 20 concepts. Each has a different mechanic, covering the core idea, the interaction, why it's unexpected, why it's useful and how to prototype it.
- **[prototype/index.html](prototype/index.html)** is *Sounding*, one playable sea where 14 of those concepts coexist.

## Running it

Open `prototype/index.html` in a desktop browser. It's a single file with no build step and no backend. Fonts load from Google Fonts, and the page falls back to system fonts when offline.

It is built for a mouse or trackpad plus a keyboard. Touch works for tapping, holding, dragging, circling and double-tapping, but tide (scroll) and the keyboard primitives need a desktop.

## What you're looking at

*Sounding* simulates the Calder Strait, a fictional sea with procedurally generated coastlines. The simulation runs 108 hours of traffic: 24 hours of history and up to 12 hours of forecast around a live clock that advances 3 sim-minutes per real second. About 230 vessels follow A* shipping lanes between eleven ports. They include tankers, container ships, ferries, trawlers and tugs. Scripted into that traffic is an intelligence picture:

- two ship-to-ship transfers, one in the past and one forecast
- a cargo ship that switches its transponder off every three hours
- a vessel spoofing an anchorage position while it loiters over a subsea cable
- trawlers working inside a marine reserve
- a renamed and reflagged shadow fleet that shares one registered address
- a bulk carrier drifting dead in a traffic lane
- two contacts that have never transmitted at all

Nothing on screen is labelled as a control. The row of dots at the bottom right counts primitives as you find them. If you stay idle for ten seconds, a ghost gesture drifts across the water to suggest one you haven't tried.

<details>
<summary>Spoilers: every gesture</summary>

| Gesture | Primitive | What it does |
|---|---|---|
| Tap a vessel | Dossier | The file unfolds along origami creases, most urgent fold first, toward open space. |
| Drag a dossier to the bottom edge | Harbour | It folds into a paper boat. Tap the boat to reopen it. |
| Press and hold a vessel | Gravity well | Related vessels fall into orbit, with orbit radius set by the kind of tie. Hold longer for a second-degree ring. |
| Drag a vessel | Leash | Scrub world time along that ship's own track. |
| Circle the water | Clockwork | Wind time. Clockwise goes forward and the radius sets the gear ratio. It springs back to live. |
| Draw a line | Boom | Shows predicted crossings in the next 6 h, with ETAs. |
| Draw a closed loop | Membrane | The boundary ripples on every entry or exit and keeps a short log. |
| Short slash through a boom or membrane | Cut | Removes it. |
| Double-tap water | Sonar | Silent vessels echo back. Ping from a second spot for a fix. |
| Press and hold water | Undertow | Releases dye that the traffic field carries. |
| Hold the pointer still | Shutter | A long-exposure lens. Exposure time grows the longer you stay still. |
| Hold Space | Plate | Exposes the whole sea. Expose again for an amber double exposure. |
| Scroll | Tide | Raises the water to a risk threshold. Low-risk vessels go under. |
| Shake the pointer | Sediment | The fleet settles into risk strata, then drifts back. |
| Tap a steady rhythm on any key | Resonance | Vessels whose behaviour keeps that period pulse along. 1 s of tapping is 3 h of sea time. |
| Linger on a pink growth | Coral | Tends the alert. It withers and leaves a scar. |
| Move slowly near vessels | Approach | Labels deepen as you slow down. A careful approach to the spoofer reveals its true position. |
| Ignore part of the sea | Neglect | It fogs over, and alerts inside glow like embers. |
| Open a second window | Chorus | Another watchstander. Their attention clears your fog too. |

</details>

## Implementation notes

The file is vanilla JS with Canvas 2D for the sea and CSS 3D transforms for the origami panels.

- **World.** A height field from fbm noise with domain warping. Marching squares draw the contours, and A* runs over a coastline-distance-weighted grid, followed by string pulling and Chaikin smoothing.
- **Simulation.** Every vessel's position, AIS state and reported position is precomputed at 2-minute steps (about 3,200 steps each). Scrubbing time is therefore an array lookup, and "the future" is simply the remainder of the run.
- **Display.** Each vessel's drawn position is its true position plus a sprung offset. Gravity, sediment and repulsion change only the spring targets, which gives every rearrangement real overshoot and settle.
- **Currents.** A velocity field splatted from vessel motion, smoothed over time, plus vortex sources at anomalies. Particles and dye are advected through it.
- **Gestures.** Recognition is plain geometry. Signed turning angle separates boom, membrane and clockwork strokes. Direction-reversal runs separate shakes from circles. Dwell time drives the shutter, and inter-tap variance drives resonance.
