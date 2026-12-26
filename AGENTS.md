# Development

Work one approved step at a time. Add only intentional, authored work. Keep scope and documentation minimal. Run `npm run sync:modules` when adding or removing client JavaScript files; the test command verifies the cache-busting map. Do not assume creative or technical decisions, introduce speculative systems, or expand scope without approval.

Each addition must justify its existence by making something more itself.

## Visual direction

- Maximum visual identity with minimum geometry.
- Low polygon count, not an intentionally triangulated aesthetic.
- Silhouette before surface detail.
- Exaggerate defining characteristics.
- Broad, intentional geometric planes.
- Favor blunt, chunky, toy-like forms over thin, fiddly details.
- No unnecessary bevels or subdivisions.
- Use textures for details that don't need geometry.
- Add polygons only when they meaningfully improve the result.

## Runtime ownership

- The shared game motor owns root movement, facing, foot contacts and solid-obstacle resolution using cached authored geometry. The walk presenter and reach/throw actions layer poses on its rig; they do not own gameplay position.
- The rig and shared IK solver own bone transformations. Garments and held objects use their actual bones/sockets.
- The shared world owns inventory, transfer timing and validation; item locations are authoritative and pocket membership is derived once per transaction or revision. Local and remote actors use the same held-item and transfer presenters. The hotbar reads confirmed state.
- The shared layout owns deterministic generation; scatter owns instance buffers and flushes dirty batches once per sync or animation frame. Campfire state owns availability, fuel and ignition; its composition owns visuals. Surface pigments are reusable pure samplers. Transfers retain the same item identity.
- Viewport owns camera, projection, picking and environment visibility. Effects own only their visual state; grass and bush contact reactions use nearby rendered actor positions and never change gameplay state.
- Keep static props batched, allocate optional effects on first use, and cache unchanged work. Generation retains only tiny tree placement facts; LODs build mesh buffers on demand. Register immutable scene bounds with the shared light query; moving props and actors keep live bounds. Measure before replacing working systems; don't trade away visual or interaction quality to claim a speedup.

## Multiplayer direction

- Design for an authoritative shared simulation (local authority in the current prototype; a host/server later). Do not build separate single-player and multiplayer rules.
- Gameplay state must be plain, serializable data with stable entity/item IDs, independent of meshes, instance indices, DOM, camera and animation. Seed and version generated gameplay layouts; cosmetic randomness can remain local.
- Input expresses intent in world coordinates and IDs. The simulation validates ownership, reach, capacity and availability, and commits each transfer once. Rendering, IK, particles, sound and UI present the result; they never grant items or determine shared outcomes.
- Use explicit elapsed simulation time in rules, not frame count or wall-clock time. Use the shared 60 Hz simulation tick, stable commands and snapshots. Test conflicts (two players collecting one item, competing pot placement), reconnect and late join.
- Keep local controls responsive: predict movement and interpolate remote presentation later; reconcile to authoritative outcomes. Do not network individual bones, particles, grass or other cosmetic detail. Colyseus is the selected room/transport library; keep it at the boundary and use its SDK and schema sync rather than inventing a transport. No speculative account or matchmaking system.
