# Development

Work one approved step at a time. Add only intentional, authored work. Keep scope and documentation minimal. Do not assume creative or technical decisions, introduce speculative systems, or expand scope without approval.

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

- The walk motor owns root movement, facing and foot contacts. Reach/throw actions layer poses on its rig; they do not move or reset the character.
- The rig and shared IK solver own bone transformations. Garments and held objects use their actual bones/sockets.
- The interaction controller owns inventory, action lifecycle and item transfers. The hotbar is a view/gesture adapter, not a second inventory.
- Scatter owns generated prop records and their instance buffers; campfire owns its fuel, ignition and stack. Transfers retain the same item identity.
- Viewport owns camera, projection, picking and environment visibility. Effects own only their visual state.
- Keep static props batched, allocate optional effects on first use, and cache unchanged work. Measure before replacing working systems; don't trade away visual or interaction quality to claim a speedup.
