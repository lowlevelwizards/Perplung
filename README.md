# Perplung

A small Babylon.js game prototype. The static GitHub Pages build runs offline; no account or server is required.

## Runtime

| Owner | Responsibility |
| --- | --- |
| `src/game/layout.js` | Versioned, seeded world generation and terrain queries; identical in browser and server. |
| `src/game/motor.js` | Fixed-step movement, turning and planted contacts, using plain data. |
| `src/game/world.js` | Players, item locations and inventory, command validation, transfer timing, and campfire progression. One authority. |
| `src/game/actions.js`, `campfire-state.js` | Shared timings and rules. No renderer dependency. |
| `src/game/local-client.js` | In-process transport for the current game. |
| `src/character`, `src/environment`, `src/compositions`, `src/effects`, `src/workbench` | Babylon geometry, pose, IK, interpolated effects, camera, input and UI. |
| `server/room.js`, `src/network/room-client.js` | Colyseus room and SDK connection/command adapter. Same simulation, no duplicate gameplay rules. |

Authoritative simulation runs at 60 ticks/sec; the room publishes schema changes at 20 Hz. Items have IDs and exactly one location (ground, inventory, in transfer, firepit or consumed). Player identity comes from the room, not a client-provided ID. Seeded layout and static cosmetics aren't streamed each frame. Checkpoints are plain JSON with version, tick, complete motor state and pending transfers; state patches carry compact shared changes. Player approach assistance is client input; the host validates final interaction distance, capacity, facing where required, selection, ownership and command ordering.

## Local multiplayer development

```sh
npm ci
npm test
npm run test:room
npm run server
```

The server defaults to loopback on port 2567. Set HOST/PORT explicitly for a deployment. The transport smoke test connects multiple SDK clients, races a pickup, reconnects with inventory intact, late-joins and observes a subsequent drop.

**Current boundary:** the live browser uses the local authority adapter. The Colyseus room and SDK are operational in development, but browser online-mode UI, remote avatar presentation, latency prediction/reconciliation, deployed HTTPS/WSS server, accounts and durable saves are not shipped. Connect the browser adapter and prove a two-phone session before adding more multiplayer features. Keep those steps isolated; don't duplicate or rewrite the simulation to connect it.
