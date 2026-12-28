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
| Adversary voice | ElevenLabs TTS via `scripts/render-voice.ts` | **Rendered 23 Dec 2026**: 292 lines (274 first, 18 added the same day), premade voice *River* (`SAz9YHcvj6GT2YYXdXww`), model `eleven_v4_turbo`, 6,530 credits in total on the owner's **Free** plan. The subscription page listed a commercial licence for speech on Free at render time; attribution is shown on the title screen ("VOICE · ELEVENLABS"). Re-verify ElevenLabs terms before any commercial use. | — |
| HEAT police-AI radio voice | ElevenLabs TTS via `scripts/render-voice.ts --heat` | **Rendered 28 Dec 2026**: 34 lines (1,483 characters), plus 6 line-of-sight lines later the same day (40 lines, 1,801 characters in all), same voice *River* and model `eleven_v4_turbo`, Free plan. Played through a Web Audio radio filter. | 28 Dec 2026 |
| HEAT city, buildings, window interiors, road paint, lights, grade | Built in code (`src/heat/scene.ts`) | Original | Dec 2026 |
| HEAT engine, siren and squelch sounds | Synthesised live with Web Audio (`src/heat/sound.ts`) | Original | Dec 2026 |
| Asphalt, concrete, red brick textures; *Potsdamer Platz* HDRI | Poly Haven (polyhaven.com), see `public/textures/CREDITS.txt` | **CC0** (public domain) | Dec 2026 |
| Hero car (*V12 Goblin* by ollitei) | Sketchfab, see `public/models/CREDITS.txt` | **CC BY 4.0**, credited on the title screen; repainted, materials rebuilt | 28 Dec 2026 |
| Police and traffic cars (by Daniel Zhabotinsky) | Sketchfab, see `public/models/CREDITS.txt` | **CC BY 4.0**, credited on the title screen; merged, repainted | 28 Dec 2026 |
| City buildings (3 brick buildings, instanced across the city) | "Downtown City MegaKit" by Quaternius, see `public/models/CREDITS.txt` | **CC0** | 28 Dec 2026 |
| Modular facade pieces (29) and 3 room pictures, assembled into buildings in code | Same "Downtown City MegaKit" by Quaternius, see `public/models/CREDITS.txt` | **CC0** | 28 Dec 2026 |
| Typography | System font stacks only (no web fonts shipped) | n/a | — |
| three.js | npm `three@0.188.0` | MIT | — |

No assets from GTA or any other game, and no real car brands. The only third-party assets are the CC0 textures and CC BY 4.0 car models above.
