# Perplung

A small Babylon.js game prototype. The static GitHub Pages build defaults to offline play; the Multiplayer button can connect to a running Colyseus server.

## Runtime

| Owner | Responsibility |
| --- | --- |
| `src/game/layout.js` | Versioned, seeded world generation and terrain queries; identical in browser and server. |
| `src/game/motor.js` | Fixed-step movement, turning and planted contacts, using plain data. |
| `src/game/world.js` | Players, item locations and inventory, command validation, transfer timing, and campfire progression. One authority. |
| `src/game/crafting.js` | Seeded baskets, ground recipes, torch ignition and burn deadlines. |
| `src/game/actions.js`, `campfire-state.js` | Shared timings and rules. No renderer dependency. |
| `src/game/local-client.js` | In-process transport for the current game. |
| `src/character/` | Shared rig, IK, held objects and animation presentation for local and remote characters. |
| `src/environment/` | Shared terrain/geometry/ecology plus Babylon scenery renderers; plain layout queries never depend on the renderer. |
| `src/environment/streaming/` | Regional residency, LOD transitions, resource ownership and graphics quality. |
| `src/compositions/`, `src/effects/` | Visual compositions and bounded, shared effect emitters; never grant gameplay state. |
| `src/workbench/`, `src/workbench/scene/` | Interface/input, scene picking, camera and confirmed world-item presentation. |
| `server/room.js`, `src/network/room-client.js` | Colyseus room, SDK input prediction/reconciliation and confirmed command adapter. Same simulation, no duplicate gameplay rules. Remote avatars sample shared step plans, not networked bone transforms. |

Authoritative simulation runs at 60 ticks/sec; the room publishes schema changes at 20 Hz. Items have IDs and exactly one location (ground, inventory, in transfer, firepit or consumed). Player identity comes from the room, not a client-provided ID. Seeded layout and static cosmetics aren't streamed each frame. Checkpoints are plain JSON with version, tick, complete motor state and pending transfers; state patches carry compact shared changes. Player approach assistance is client input; the host validates final interaction distance, capacity, facing where required, selection, ownership and command ordering.

World time derives from the shared tick (18-minute day, starting at 09:00). The outdoor lighting controller owns a single sky, fill/key lights, fog, and shared contact/effect pigments. The campfire uses bounded nearby mesh receivers. Workbench scrubbing and pause are local visual previews only; cooking and movement always use the original simulation tick.

Cooking uses the same authoritative transfers: raw mushrooms roast for three seconds and pop back onto the ground as the original cooked item. With a pot in place, add three raw mushrooms to fill the broth, light the fire and tap to stir; the resulting soup has four shared servings. Tap the pot to consume one, or equip a roasted mushroom and eat it. The pot stays seated until its contents are finished. Vitality is a single authoritative exertion and recovery budget, not a hunger timer. Walking recovers current vitality; running currently has no drain. Jumps cost 7, and committed mantles/climbs cost 8/14. Exhaustion reduces the recoverable cap once per episode; recover to re-arm. Raw berries/mushrooms restore 12/20 current, roasted mushrooms repair 12 cap and restore 12 current, soup restores 25 current and 6 cap plus up to 15 golden prepared reserve. Reserve is spent first and expires at the next actual dawn. Rest anywhere with free hands; within warmth of a lit fire or coals, rest also repairs the cap after current is full. Bramble entry, hard landings and sustained contact with flame use the same budget. Full nourishment rejects wasteful consumption. A small overhead arc fades after changes settle. All food, injury, and exertion rules live in the simulation; clients display confirmed results.

Physical crafting starts with woodland baskets: open to pop out cloth, return one small item to the open basket to close it, and reopen to retrieve the exact stored item. Drop cloth and a stick together on the same dry support, then hold the highlighted ingredients until the craft completes. Equip the resulting torch and tap a lit campfire. Hold to ignite the campfire itself. A lit torch occupies the left-hand carry slot (the right hand stays free), drops still alight, and can be picked up without pocket capacity. Wet heads extinguish; spent fuel produces a separate burnt torch using the same mesh. The cloth head chars progressively; nearby torches share bounded flame/smoke pools and a single portable light. The recipe consumes exact item IDs; creation, fuel and basket discovery replicate through the same authoritative world and checkpoints.

## Local multiplayer development

```sh
npm ci
npm test
npm run test:room
npm run test:prediction
npm run server
```

The server serves the complete game and WebSocket room on port 2567. Open http://localhost:2567, tap Multiplayer, then Create room. Copy the invite link to another browser. Offline still works without a server.

**Two phones on the same Wi-Fi:** run `HOST=0.0.0.0 npm run server` on the computer hosting the game (PowerShell: `$env:HOST="0.0.0.0"; npm run server`). Open the printed LAN play URL on the first phone, create a room, then share its invite link with the second. Allow the server through the local firewall if prompted; no router port forwarding is needed.

**Internet play:** deploy the included Dockerfile to a WebSocket-capable Node/container host with HTTPS/WSS. Set `PORT` as the host requires and `HOST=0.0.0.0`. Use that HTTPS address in Multiplayer on GitHub Pages, or use the server's own hosted game URL. GitHub Pages alone cannot run Colyseus. The repository does not provision or charge for hosting.

Input prediction uses Colyseus's ordered input handle and SimReconciler with the actual shared motor. A private authoritative motor checkpoint is paired with processed input acknowledgements; replay is simulation-only. Remote step plans are buffered by six ticks and sampled with the same planted-contact presenter. Item transfers and hotbars change only after server confirmation; late join receives the current room state, and a 20-second reconnect window preserves inventory and identity. A permanent room exit releases carried items.

The development room and prediction smoke tests verify contested pickup, late join, reconnect, and convergence under simulated 120 ms RTT. Online rooms are invite-code prototypes, not persistent accounts or saved worlds.

### Graphics and performance
Open the bottom workbench tray to choose Graphics: Balanced (default), Performance (80% linear render resolution, earlier distant LOD and a tighter streaming budget), or High (up to 125% resolution on high-DPI displays and longer detail distances). The choice is saved only on this device. Nearby geometry, contact interactions, item identity, lighting and authoritative simulation are unchanged. LOD uses CSS screen size and the camera's actual FOV axis rather than GPU resolution. Append `?perf=1` for the optional 60-second report, including resolution, CPU phases, frame intervals, scene/geometry residency, draw counts and available JS heap measurements. Frame intervals and resident vertex counts are not GPU memory or GPU time.

### Habitat scatter
The versioned seed places primary trees, stumps and rocks before dependent rock groups, matching fallen logs and understory bushes. Shared habitat rules choose real prop perimeters, dirt boundaries or open meadows; small colonies sample short arcs instead of random distant offsets. Grass keeps full root clearance and spreads over more distinct anchors; stones and pebbles can inherit local mineral color. Solid rock groups reserve walking clearance. The layout/protocol version changes with geography so old rooms cannot mix incompatible seeded worlds.

A canonical spring-fed creek follows the shared hill field through two widened basins. The terrain lattice owns bank and bed height, clipped water depth, shallow trail fords and dry habitat placement. River gravel, bank vegetation and grounded crossing rocks/logs use the existing scatter and traversal systems. Water renders in only occupied tiles with a shared depth-tinted animated shader, exact shoreline geometry and bounded contact droplets; no reflection render target or fluid simulation.

Resource scarcity is controlled by per-family counts and a single owning chunk for each anchor; sticks and stones use at most one slot per anchor, and mushrooms use a single colony of one or two without bushes. Grass is composed from irregular, size-weighted prop skirts, intermittent short trail-edge colonies and world-seeded meadow patches of varying size, height and density. A bounded gap-filling pass plants tiny colonies in otherwise bare open stretches rather than lone uniform tufts. Patch seeds cross chunk boundaries, while each root belongs to one domain. The shared grass material, LOD thinning and localized 128-tuft batches (64 on lower uniform budgets) are unchanged; only a fraction of tufts receive separate contact decals and all near tufts keep contact bend/recovery.

Well Fed from soup persists for up to 180 seconds or the next dawn, reduces exertion costs by 35%, and never soaks injury damage. Normal running is free. Raw forage restores current vitality, cooked mushrooms repair capacity, and warm fireside rest recovers current faster before repairing capacity.
