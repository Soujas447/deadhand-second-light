# COMPETITION INTELLIGENCE — Ultimate AI Game Hackathon

Researched 2026-12-23 directly from the official event page, which was opened and read in full in a browser. The section bodies are rendered client-side, so a plain fetch misses them; they were read from the live page.

## Official sources (read)

| Page | URL |
|---|---|
| Event page (primary authority) | https://starfieldlabs.ai/ai-hackathons/ultimate-ai-game-hackathon |
| Generic hackathon rules (overridden by the event page where they differ) | https://starfieldlabs.ai/hackathon-rules |
| Site FAQ (generic) | https://starfieldlabs.ai/faq |

Organiser: **Starfield Labs** (successor to lablab.ai). Partner: **ElevenLabs**.
Not affiliated with Rockstar/Take-Two (stated in the event FAQ).

## Deadline — VERIFIED

- **Submissions close: Sunday 31 January 2027, 22:59 UTC (23:59 CET, Warsaw time).**
- Editing locks at the same moment. The submission can be edited until then.
- Build window opened 30 Nov 2026, 17:00 UTC.
- On 2026-12-23 that leaves **~39 days**.
- If a technical problem blocks submission, contact the organisers *before* the deadline. Only they can extend it.

## Eligibility — VERIFIED

- Anyone 18 or older, anywhere in the world. Free.
- Teams of 1–6.
- "The game must be new and built for this hackathon. Engines, libraries, models and your own earlier tools are fine; say what you reused."
- Rights: "Use only assets you made, generated or have the rights to." No characters, art, maps, music or code from GTA or any other game you don't hold the rights to.

## Exact submission requirements — VERIFIED (event page, "What to submit")

Required:
1. Project title, up to 80 characters
2. Summary, up to 280 characters
3. Cover image
4. Technologies used
5. PDF presentation: one file, up to 50 MB
6. **YouTube link** to the video, up to 5 minutes. The event page asks for a YouTube link; the generic rules page mentions an MP4 upload. Follow the event page and keep an MP4 ready as well.
7. **Demo: a link to a playable build, free for judges**
8. **Public GitHub repository with a README that says how to run the game and how you used AI**

Optional (ElevenLabs bonus prize): answer the ElevenLabs question in the form, and mention ElevenLabs in the README and video.

"Main rule: put it in your README: which tools and models you used, and what each one did."

**Instant game over** (verbatim categories): "A game the judges can't play"; copied characters, art, maps, music or code from other games.

## Judging criteria — VERIFIED (no weights published)

"Four stats on your character sheet":

| Criterion | Official wording | What it means for us |
|---|---|---|
| **Gameplay** | "Is it fun? Do players say 'one more run' at 2 a.m.?" | Must be fun and replayable, not only cinematic. Cross-session memory ("it remembers you") is our replay hook. |
| **Use of AI** | "How effectively and creatively AI is used, in the pipeline and in the game." | Both count: AI *in* the game (adaptive adversary) and AI *in the pipeline* (Claude Code, ElevenLabs voice rendering). Document both. |
| **Technical execution** | "Mechanics, controls and performance. Smooth, stable, no game-breaking bugs." | Reliability beats spectacle. Fixed-quality tiers and no hard dependency on live services. |
| **Architecture and code** | "How the game is engineered: structure, code quality and how the systems fit together. The part players never see, but judges do." | Clean modules, tests, typed contracts, an architecture doc and a simulation harness. |

Judges: "People who make games and build with AI for a living" — not yet revealed.

The generic rules page's default criteria (Application of technology / Originality / Business value / Presentation) are **overridden** by the event page's four criteria above.

## Prizes — VERIFIED

- Grand prize (1 team): PS5 Pro + GTA VI + 3 months of ElevenLabs Pro for every member.
- **Best Project Built with ElevenLabs**: 3 months of ElevenLabs Scale for every member. This is a second, separate shot for us.
- ElevenLabs offers 100 free Creator codes (1 month, 131k credits). You apply with your registered email, and ElevenLabs selects applicants.

## Technology — VERIFIED

- "Any AI, any engine." Nothing is required. Suggested tools include Claude Code, three.js, Playwright, ElevenLabs, Web Audio API, Cloudflare Workers AI and OpenRouter.
- "Route 1: a web game plus a coding agent … three.js." Our stack matches the organisers' recommended route.
- **Critical organiser warning:** "Pay-per-second does not survive judging … judges must play free. Export what you generate, or keep live AI behind your own server with a spending cap and a fallback."
- "Check each tool's licence and plan … keep a note of the tool, plan and date for every AI asset."

## Risks and restrictions

| Risk | Mitigation |
|---|---|
| Judges can't play (instant game over) | Static build on free HTTPS hosting. No login. No required API key. Works offline after load. Tested on integrated-GPU quality tiers. |
| Live LLM/TTS costs or outages during judging | The adversary's *decisions* are fully local (belief model + strategy). Every line it can speak comes from an enumerable grounded catalog, so the whole voice set can be **pre-rendered with ElevenLabs** and shipped as files. With no audio files present, it falls back to subtitles plus a synthesized voice-presence tone. |
| ElevenLabs output licence | ElevenLabs paid tiers (including Creator) grant commercial use. The free tier requires attribution. Record plan and date in `ASSETS_AND_AI_LOG.md`. **Unverified** for the hackathon-provided codes. |
| IP / "inspired by" | Fully original procedural world, geometry, shaders, music and sound. No third-party game assets. Film references (Dune, BvS) are tonal direction only. Nothing is copied. |
| No ElevenLabs/Anthropic key in this dev environment (verified 2026-12-23) | The voice pipeline script is built and ready. Voice is **not yet rendered**. This must be done before submission, by applying for a Creator code or using an existing key. |

## Unverified items

- Exact judges and whether finalist rounds exist ("revealed soon").
- Whether the ElevenLabs prize is judged separately by ElevenLabs staff.
- Any weighting between the four criteria (none is published, so treat them as equal).

## Strategy for maximising score

1. **Gameplay:** a tight 3-minute run with a real decision every ~20 s. Shared-risk tension (the "Deadhand" auto-trigger) gives every choice weight. Replay hook: the adversary remembers previous encounters (localStorage) and calls out your old habits.
2. **Use of AI (in game):** a genuinely adaptive opponent. Dirichlet/Markov belief model with explicit uncertainty, an expected-utility strategy with explainable stances, character evolution driven by state, and dialogue grounded in recorded evidence. **Proven** by a seeded simulation harness (`npm run eval`) against scripted bot players and a dev-mode overlay that shows beliefs live.
3. **Use of AI (pipeline):** Claude Code built the code, shaders and tests. ElevenLabs renders the full voice catalog (and optionally SFX). Every tool and what it did goes in the README.
4. **Technical execution:** deterministic engine, commit-reveal fairness (SHA-256 sealed adversary move, verifiable), quality tiers, refresh recovery and zero runtime service dependencies.
5. **Architecture & code:** strict TypeScript, separate subsystems with typed contracts, vitest suite, simulation harness, architecture diagram.
6. **Presentation:** a 2–3 minute trailer captured from the real game (OBS), Run A vs Run B shown via dev overlay, PDF deck, 16:9 cover from an in-game frame.
