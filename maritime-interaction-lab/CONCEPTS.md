# Maritime Interaction Lab: 20 primitives

A maritime intelligence tool has a few jobs: watch a sea full of moving things, notice the few that behave wrongly, and explain why. Conventional tools do this with tables, filters, timelines and side panels. Each concept below replaces one of those widgets with a physical mechanic, in which the gesture is also the query.

Every concept uses a different mechanic. Concepts marked **●** are playable in [`prototype/index.html`](prototype/index.html), which puts them all in one simulated strait. Nothing there is labelled. You find each one by trying things, and the sea keeps a count of what you've found.

---

## 1. Undertow ●
*Fluid dynamics: Lagrangian dye tracing*

**Core idea.** The traffic is rendered as a velocity field, so shipping lanes look like currents. Anomalous vessels inject vorticity into the field, and the water around them visibly churns.

**Interaction.** Press and hold on open water to release dye. The dye is carried by the traffic field, so it streams down lanes, pools where vessels converge and tears apart at junctions. Move the pointer while holding to paint dye across a lane.

**Unexpected.** You query by injecting something and watching where it goes. Nothing is selected, and the answer is a stain spreading over the sea.

**Useful.** "Where does traffic leaving this anchorage end up?" is a flow question that point-selection tools answer badly. Dye shows reachability, convergence and dispersal at once. Turbulence makes anomalies visible from the corner of your eye without any icon.

**Prototype.** Splat each vessel's velocity into a coarse grid using Gaussian weights, smooth the result over time, and advect a few thousand particles through it on Canvas 2D. Fading trails use a `destination-out` fill. Stable-fluids in WebGL is the upgrade path.

## 2. Gravity Well ●
*Particle physics: mass and orbits*

**Core idea.** Selecting an entity gives it mass. Everything related to it falls into orbit around it, with orbit radius set by relationship strength. Unrelated traffic is pushed away.

**Interaction.** Press and hold a vessel. The longer you hold, the more mass it gains. Vessels it met at sea fall into the innermost orbit, ships sharing its registered owner sit further out, and ships it berthed beside sit on the rim. Hold longer still and second-degree relations appear on an outer ring. Release, and everything springs back to its true position with damped overshoot.

**Unexpected.** A network graph appears with no graph view. The map deforms into one and then deforms back, and each related vessel falls in from its real compass bearing, so the geography survives the deformation.

**Useful.** It gives link analysis in context: who is connected, how strongly, and where those connections physically are right now. A thread from each orbiting vessel back to its true position keeps the deformation honest.

**Prototype.** Each vessel's display position is its geographic position plus a sprung offset. The well only changes the offset targets, and a critically under-damped spring provides the physics.

## 3. Shutter ●
*Photography: attention as exposure time*

**Core idea.** Time is an exposure. Holding still opens the shutter under your cursor, and history develops there as light trails. The longer you look, the further back it reaches.

**Interaction.** Rest the pointer anywhere. A lens opens, and trails accumulate from the last hour, then the last six, then the last day. Loitering vessels burn bright knots and transits draw clean lines. Gaps in a trail are periods when the transponder was off. Moving the pointer closes the shutter. Hold **Space** to expose the entire sea, and expose again to lay a second plate over the first in a different tint for comparison.

**Unexpected.** No timeline control exists. Your own stillness is the parameter.

**Useful.** Pattern-of-life analysis means asking what normally happens here, and the answer comes from where you are already looking. Double exposure turns "what changed between these two periods" into a picture.

**Prototype.** Dwell detection on pointer velocity, then the track history drawn with additive (`lighter`) blending, clipped to a growing circle. Plates are offscreen canvases that fade.

## 4. Terraform ●
*RTS games: change the terrain instead of opening menus*

**Core idea.** Queries are features you build into the sea. Their behaviour persists and reacts.

**Interaction.** Draw a line across water to lay a **boom**. It immediately shows who will cross it in the next six hours, with dashed predicted paths and an ETA where each one crosses. Draw a closed loop to grow a **membrane**. The water inside ripples whenever a vessel enters or leaves, and it keeps a short log. Strike through either one with a short slash to cut it away.

**Unexpected.** A geofence normally means a form with coordinates. Here the operator just draws, and the boom or membrane responds to traffic by itself.

**Useful.** Chokepoint monitoring, "who will cross the cable corridor tonight" and arrival watch near a terminal all become things you draw in a second. Because they stay on the sea, they double as an always-on alerting layer.

**Prototype.** Classify strokes by closure and total turning angle. Run segment-intersection tests against each vessel's predicted track. The membrane's rippling edge is a resampled polygon displaced along its normals by travelling, decaying waves.

## 5. Origami Dossier ●
*Origami: disclosure along creases*

**Core idea.** A vessel's file is a sheet of folded paper. It unfolds panel by panel toward the open part of the screen, and the order of the folds depends on context.

**Interaction.** Tap a vessel. Its identity panel appears, and the rest unfolds along its creases. A vessel with anomalies opens the evidence fold first, while a clean vessel opens its pattern of life first. Ties and history unfold after that. A thread keeps the paper tied to the moving ship. Drag the dossier to the bottom edge and it folds into a small paper boat moored in the harbour. Tap the boat to unfold it again.

**Unexpected.** Progressive disclosure becomes a physical sequence with direction and ordering, instead of an accordion or a tab strip.

**Useful.** The most important fold opens first. The unfold direction avoids covering the area being studied. Saved items keep the shape and name of what they came from, instead of becoming rows in a bookmarks list.

**Prototype.** Nested DOM panels with `transform-style: preserve-3d`, each rotating 178° around its shared edge, plus a fold shade on the front face. The order and direction are chosen at open time.

## 6. Coral ●
*Biology: alerts as colonies*

**Core idea.** Alerts are organisms. They grow while nobody attends to them, send spores toward wherever the operator is looking, connect to related alerts with fibres, and wither when tended, leaving a scar on the sea.

**Interaction.** Anomalies sprout branching colonies on their vessels, and the size of a colony is how long it has been ignored. Old colonies release drifting motes that swim toward your cursor; hover one to see a thread back to its source. Linger on a colony to tend it. It withers, its fragments drift off on the current, and a small scar remains as a record of the incident.

**Unexpected.** There's no inbox and no badge count. Priority is visible as growth, neglect is visible as spores, and history is visible as scar tissue.

**Useful.** Unattended age is the most important property of an alert, and here it is the most visible one. Correlated alerts physically connect. Spores carry a reminder to wherever your attention actually is.

**Prototype.** A seeded recursive branch generator, drawn up to a growth fraction on Canvas 2D. Spores are steering agents.

## 7. Sediment ●
*Granular physics: shake to sort*

**Core idea.** The sea is a jar of sediment. Shake it and the vessels lift off the map and settle into strata by risk, the heaviest at the bottom. Leave it alone and they drift back to where they belong.

**Interaction.** Shake the pointer in quick zigzags. Grains jitter, the water clouds, and four labelled strata form. Each vessel keeps its left-to-right order, so it falls roughly straight down from where it was. Tap any grain to open its dossier. After a few quiet seconds the sea reassembles.

**Unexpected.** Sorting is a physical act. Shaking out of frustration is exactly the gesture that ranks everything.

**Useful.** It gives an instant risk ranking without leaving the map's frame of reference, and it is reversible. Strata counts work as a summary that needs no chart.

**Prototype.** A direction-reversal detector on pointer runs, which separates zigzags from circles. Grains have per-vessel spring stiffness weighted by risk, so heavy grains fall first.

## 8. Tide ●
*Hydrology: the water level is the filter threshold*

**Core idea.** Scrolling raises and lowers the sea. Vessels below the risk line go underwater, still faintly visible through the water. The riskiest ones stay above the surface with foam breaking around them.

**Interaction.** Scroll. A tide staff at the left edge shows the level. Submerged vessels shimmer and blur. Emerging ones get a surf ring.

**Unexpected.** A threshold slider becomes an environmental condition. Context isn't removed, just drowned.

**Useful.** Continuous filtering never hides the denominator, so you can still see the routine traffic you've filtered out. It works with every other primitive because nothing leaves the screen.

**Prototype.** A per-vessel submersion value eased toward `risk < tide`, plus a water-masked darkening layer generated from the height field.

## 9. Clockwork ●
*Mechanical watches: winding time*

**Core idea.** Time is a spring you wind. Circling the water scrubs time, and the circle's radius is the gear ratio.

**Interaction.** Drag in circles on open water. Clockwise runs forward into a forecast and anticlockwise runs back into the archive. Tight circles move minutes per turn and wide circles move hours. Let go, and time holds for a moment, then unwinds back to live.

**Unexpected.** Scrubbing needs no track, and granularity is in the same gesture rather than a zoom control. It is spring-loaded, so you can't get lost in the past.

**Useful.** Fast, precise and reversible temporal exploration that works anywhere on the map, even with both eyes on a single ship.

**Prototype.** Accumulate the signed turning angle of the stroke. Past 1.25 turns, switch to winding, and map the turning delta to time with a radius-dependent exponent.

## 10. Leash ●
*Direct manipulation of time through an object*

**Core idea.** A vessel's wake is a timeline. Grab the ship and drag it along its own track, and the whole world's clock follows.

**Interaction.** Drag a vessel. Its full track appears, solid for the past and dashed for the forecast, with hour ticks. Wherever you pull it, every other vessel jumps to where it was at that moment.

**Unexpected.** Time is controlled from inside the data. The ship's path is the scrubber.

**Useful.** "Where was everyone when *this* ship reached the rendezvous point?" becomes one drag. It answers synchrony questions that a global timeline can't frame.

**Prototype.** A windowed nearest-point search along the precomputed track that favours continuity, so a self-crossing track doesn't jump.

## 11. Sonar ●
*Acoustics: active search and triangulation*

**Core idea.** Silent vessels can't be selected, so you have to look for them. A ping travels at a physical speed and echoes back from things that aren't broadcasting.

**Interaction.** Double-tap the water. A ring expands, honest vessels tick quietly as it passes, and silent ones return a pink arc. One ping gives range and rough bearing. Ping again from somewhere else and the two arcs fix the contact. Vessels whose echo disagrees with their reported position get a mismatch line. Some contacts have never transmitted at all, and fixing them starts a new alert.

**Unexpected.** Detection is active, spatial and imprecise. Precision comes from your own second gesture.

**Useful.** It makes the difference between *reported* and *observed* tangible, and that difference is central to dark-fleet work. Triangulation is a natural metaphor for multi-sensor fusion.

**Prototype.** Expanding rings tested against true positions, with arc echoes. A fix is declared when two echoes of the same contact from separated origins are alive at once.

## 12. Murmuration
*Collective behaviour: set algebra by flocking*

**Core idea.** A selection is a flock. Fleets are compared by making them physically meet.

**Interaction.** Lasso a group, which then flocks after your cursor like starlings. Drop it onto another flock. Shared members bond and glow, members of only one flock stay at the edges, and the overlap is the intersection. Fling a flock off-screen to dismiss it.

**Unexpected.** Union, intersection and difference become emergent behaviour instead of Venn diagrams or boolean query builders.

**Useful.** Comparing "vessels that called at port A" with "vessels that went dark this week" is a daily analyst task, and here it takes one drag.

**Prototype.** Boids with attraction to the cursor, plus a bonding force when two flocks share members. Canvas or WebGL instancing.

## 13. Resonance ●
*Music: query by rhythm*

**Core idea.** You can search for vessels by tapping their rhythm. Behaviour has periodicity, such as ferry crossings, trawl hauls and a transponder that switches off on a schedule.

**Interaction.** Tap a steady beat on any key. One second of tapping is three hours of sea time. Vessels whose behaviour keeps that period pulse in time with you, and a faint chord links them. Change tempo to hear another family.

**Unexpected.** A temporal pattern query typed with a finger, with no frequency analysis UI anywhere.

**Useful.** Periodicity is a strong but hidden signal. A cargo ship that keeps a ferry's rhythm, going silent every three hours, stands out instantly when you tap that tempo.

**Prototype.** Inter-tap interval statistics with a coefficient-of-variation gate, matched against period estimates derived from the simulation. Phase-locked pulse rings follow the last tap.

## 14. Sundial
*Optics: the cursor is a light source and shadows are forecasts*

**Core idea.** Every vessel casts a shadow along its predicted path. The distance from your light sets the forecast horizon. Where shadows overlap, encounters are predicted.

**Interaction.** Move the pointer around the sea. Shadows lengthen as you move away from a vessel and shorten as you approach. Darker overlaps mark future close-quarters situations. Hold still to "noon" the light, which freezes the horizon.

**Unexpected.** Prediction horizon is controlled by lighting geometry, with no forecast slider.

**Useful.** It offers collision and rendezvous anticipation, and an intuitive sense of where traffic will be dense, without committing to one forecast time.

**Prototype.** Per-vessel future polylines rendered as blurred, multiply-blended strokes with length tied to pointer distance. Overlap density comes from an accumulation buffer.

## 15. Stigmergy ●
*Ant colonies: attention leaves pheromone*

**Core idea.** The interface remembers where operators have looked. Water nobody watches slowly fogs over, and alerts inside the fog glow through it. Several operators share one fog.

**Interaction.** Just work. Areas you neglect haze over within a minute or two. An anomaly in the haze shows as an ember. Open a second window to add another watchstander: their cursor wake clears fog too, and you can see where they're looking.

**Unexpected.** The UI reads your attention, not your clicks, and it represents blind spots instead of hiding them.

**Useful.** Watch floors fail at the seams, where everyone assumes someone else is looking. Fog makes coverage gaps visible and shared.

**Prototype.** A low-resolution attention grid with exponential decay, rendered as a bilinear-scaled fog layer. Peer cursors travel over `BroadcastChannel`.

## 16. Hitchhiker
*Postal history: notes that travel with ships*

**Core idea.** Notes are attached to vessels, not stored in a list. A note rides along with its ship and surfaces for whoever is watching the water it reaches.

**Interaction.** Drag a word or a voice memo onto a vessel. The note becomes a small flag on its mast. When the vessel crosses into another operator's sector, the flag unfurls on their screen.

**Unexpected.** Communication is routed by geography and motion instead of by recipient.

**Useful.** Shift and sector handovers are where context gets lost. Here the context goes along with the ship.

**Prototype.** Per-vessel annotation objects, sector polygons and peer windows over `BroadcastChannel`, with a sector-entry test that triggers the unfurl.

## 17. Crease
*Topology: folding the sea*

**Core idea.** Pinch two distant regions together, and the sea between them folds like paper into a crease. The traffic between them flows through the crease, compressed.

**Interaction.** Drag two fingers (or Shift-drag) from one port to another. The space between them collapses into a shaded fold, and the two harbours now sit side by side. Release to unfold.

**Unexpected.** Space itself is the manipulated object. Distance can be removed temporarily while connection is kept.

**Useful.** Comparing origin and destination ports, such as "who left here and who arrived there", normally needs two windows. Here it needs one fold that keeps the route visible.

**Prototype.** A piecewise-linear warp of the plane in a WebGL vertex shader, with fold shading from the warp's derivative. Vessel positions pass through the same warp.

## 18. Collapse
*Quantum mechanics: future as probability fog*

**Core idea.** The future is an ensemble of possible tracks rendered as fog. Tapping inside it asserts a hypothesis, and every dependent future collapses to match.

**Interaction.** Scrub forward and each vessel blooms into a cloud of possible paths. Tap a branch, for example "assume she heads for the reserve", and the cloud collapses into one line. Vessels whose futures depended on hers re-collapse too: escorts, a rendezvous partner, port congestion.

**Unexpected.** Scenario planning becomes a physical act of observation.

**Useful.** Analysts reason in hypotheses. This makes them explicit, reversible and propagated.

**Prototype.** Monte Carlo rollouts per vessel, coupled by simple interaction rules. Hypothesis constraints filter the ensemble, which is rendered as accumulated low-alpha strokes.

## 19. Palimpsest
*Archaeology: rubbing up the strata*

**Core idea.** The sea's record is layered. Rubbing an area scrapes down through the layers, revealing older events: renames, reflaggings, port calls and incidents.

**Interaction.** Scrub back and forth over a patch of water, like charcoal on paper over a gravestone. The more you rub, the deeper you go, and older names show through, struck out under the newer ones.

**Unexpected.** Depth of rubbing is depth in history. The motion is effortful on purpose.

**Useful.** Identity laundering through serial renames and flag hopping is hard to see in a table and obvious as a stack of crossed-out names in one place.

**Prototype.** A scratch-off mask accumulated from rub-gesture energy, revealing layered event canvases sorted by age.

## 20. Skittish Data ●
*Animal behaviour: approach speed is level of detail*

**Core idea.** The data responds to how you approach it. Move fast and you get the overview. Approach slowly and vessels "confide" more detail. A vessel lying about its position shows its double only to a slow, careful approach.

**Interaction.** Sweep quickly and labels vanish. Slow down near traffic and names appear, then type, flag, speed and destination. Ease up to a spoofing vessel and a second, true hull appears with a line marking the distance between claim and reality.

**Unexpected.** Level of detail is controlled by velocity rather than zoom, and scrutiny itself is the reveal.

**Useful.** No zoom controls are needed. The level of detail follows intent, and the mechanic makes "look more carefully" literal.

**Prototype.** Smoothed pointer speed sets the label radius and detail tier. Per-vessel dwell accumulators drive the spoof reveal.

---

## Wildcards
Four more mechanics that didn't make the twenty:

- **Knots.** Trajectories are ropes. Pull one vessel's thread and it tightens around every track it's entangled with, so encounters become knots you can feel. Verlet rope physics.
- **Weathervane.** Twist the whole sea. Vessels whose heading aligns with "up" light up, so orientation itself is the heading filter.
- **Sonification.** The cursor is a hydrophone. Each vessel hums at a pitch set by its speed and a timbre set by its type, and anomalies are dissonant. You listen for wrong notes while your eyes are elsewhere. WebAudio `PannerNode`.
- **Composure.** The interface reads input agitation such as jerk, re-clicks and frantic sweeping. When you're overloaded it slows its animation, thins the particles and softens colour until you settle. It's an interface that de-escalates.
