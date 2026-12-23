# Assets and AI log

The competition asks that every tool, model and API is listed with what it did, and that builders keep "a note of the tool, plan and date for every AI asset".

| Asset | Source | Licence / rights | Date |
|---|---|---|---|
| All source code, GLSL shaders, tests, docs | Written with Claude Code (Claude Opus 5.5), directed and reviewed by the team | Team-owned (to be released under the repo licence) | Dec 2026 |
| Terrain, dune heightfield, sand ripple normals | Procedural (`src/render/terrain.ts`, `textures.ts`) | Original | Dec 2026 |
| Monolith geometry, obsidian normal/roughness/inlay maps | Procedural (`monolith.ts`, `textures.ts`) | Original | Dec 2026 |
| Sky, atmosphere, light shafts, grade | Analytic shaders (`sky.ts`, `pipeline.ts`) | Original | Dec 2026 |
| Figure | Built from primitives in code (`props.ts`) | Original | Dec 2026 |
| Score (pads, pulse, glass tone) | Synthesised live with Web Audio (`audioDirector.ts`) | Original | Dec 2026 |
| Ambience and SFX | Synthesised live with Web Audio | Original | Dec 2026 |
| Reverb impulse | Generated noise decay in code | Original | Dec 2026 |
| Adversary voice | ElevenLabs TTS via `scripts/render-voice.ts` | **Not yet rendered.** Record the plan used and the date here when rendered. Paid ElevenLabs plans grant commercial use; free-tier output requires attribution (verify current ElevenLabs terms at render time). | — |
| Typography | System font stacks only (no web fonts shipped) | n/a | — |
| three.js | npm `three@0.188.0` | MIT | — |

No assets from GTA or any other game, and no stock assets.
