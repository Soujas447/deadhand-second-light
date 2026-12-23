# DEADHAND: SECOND LIGHT

*A three-minute cinematic psychological thriller. One colossal monolith. One adversary that learns how you think.*

Two sides. Five rounds. Each round you both choose in secret:

| | |
|---|---|
| **ESCALATE** | Commit a real warhead. You have two. |
| **SIGNAL** | Threaten with nothing behind it. |
| **STAND DOWN** | Put it down. Trust. |

The choices are revealed together. If you both escalate, nothing remains. If tension climbs too far, the Deadhand fires on its own.

**New here?** The game shows a 20-second *How to play* card before your first round, and every move has plain words under it ("Fire for real", "Bluff", "Back off"). Point at a move to see exactly what it does.

**Each round, in order:**

1. **You speak first.** "I will stand down", "Mine is real", or nothing. True or not. It remembers whether you kept your word.
2. **It seals its move** having heard you (SHA-256 commitment, verified at the reveal), then answers, out of your record: *"You said that in the third round. You lied."* Sometimes it tells the truth.
3. **You commit.** Hover a move to see exactly what it does against each of its moves.
4. **Silence. Then the reveal**, explained in plain words. Real warheads erupt on the horizon and keep burning. Empty threats flare and die.

**Read it back.** Its lies leak. Each night it has one hidden *tell* (the light in the slit flickers, or it hesitates before speaking). It is right most of the time, not always. Catch it twice and it starts faking the tell on purpose, and tells you so. At the end it confesses what the tell was, so the next night you can play it better. A scripted bot that watches for the tell scores 2.7 points better per match than one that simply believes it.

**Nights.** It remembers you between visits (localStorage): "NIGHT II", what you did last time, whether you keep your word. The end screen gives a spoiler-free result to share:
```
DEADHAND · NIGHT 1 · It won 4–5
⬜🟥🟧🟥⬜
I lied 3× · it lied 4× · I caught its tell 2×
```

**Scoring.** Most *leverage* after five rounds wins (round five counts double):

| You \ It | ESCALATE | SIGNAL | STAND DOWN |
|---|---|---|---|
| **ESCALATE** | catastrophe | you +2, its bluff exposed | you +2 |
| **SIGNAL** | it +2, your bluff exposed | nothing | you +1* |
| **STAND DOWN** | it +2 | it +1* | nothing |

\*Only while the bluffer still has credibility (lost when exposed) **and** a warhead left. Tension: +20 per escalation, +8 per signal, −8 per stand-down; at 100 the Deadhand fires. Full rules: [docs/GAME_RULES.md](docs/GAME_RULES.md).

Built for the **Starfield Labs Ultimate AI Game Hackathon** (deadline 31 Jan 2027, 22:59 UTC). See [COMPETITION_INTELLIGENCE.md](COMPETITION_INTELLIGENCE.md).

## Play

- **Live demo:** *(add the hosted URL here before submission)*
- **Run locally:** Node 20+.
  ```bash
  npm install
  npm run dev        # http://localhost:5173
  npm run build      # static site in dist/ — host anywhere (HTTPS recommended for SHA-256 seals)
  ```
- **Controls:** to speak, press **1 / 2 / 3** (or click). To commit, press **1 / 2 / 3** (or click) to select, then **hold** for a moment. Hold **Space** to skip the intro. **M** mutes. **`** opens the developer overlay.
- **URL flags:** `?dev` opens the overlay, `?skip` skips the intro, `?q=low|medium|high` forces quality.
- Requires WebGL2: any current Chrome, Edge, Firefox or Safari. Tested on an Intel UHD integrated GPU.

## How AI is used

| Where | Tool / model | What it did |
|---|---|---|
| Pipeline: engineering | **Claude Code** (Claude Opus 5.5) | Designed and wrote the engine, adversary, renderer, GLSL shaders, audio synthesis, UI, tests, simulation harness and docs, and iterated on visuals by inspecting rendered screenshots. |
| Pipeline: voice | **ElevenLabs** text-to-speech (`scripts/render-voice.ts`) | Pre-renders the adversary's entire vocabulary: **274 lines, rendered 23 Dec 2026** with the voice *River* on `eleven_v4_turbo` (6,161 credits). One voice, three persona deliveries. Judges hear it with no key and no network calls to ElevenLabs. |
| In the game: the adversary | Original probabilistic AI (no runtime LLM) | Behavioural memory, a 5-model Bayesian belief system with explicit uncertainty (including whether *you* keep your word), an expected-utility strategy over (move × spoken claim), state-driven character evolution, and dialogue grounded in recorded evidence. |
| In the game: art, sound, music | Procedural, generated in code | Every texture, the terrain, the monolith, the sky, the score and every sound effect are synthesised at runtime. There are no third-party assets. |

### Is the adversary actually adaptive? Measured, not claimed

`npm run eval` plays 500 seeded matches per scripted player type against the adaptive adversary and against a **baseline with the same rules and utility but no memory**. From [docs/EVALUATION.md](docs/EVALUATION.md):

| Player type | Adaptive | Baseline | Δ |
|---|---|---|---|
| Always stands down | 6.76 | 4.79 | **+1.97** |
| Trusts what it says | 4.02 | 2.06 | **+1.96** |
| Changes strategy after round 2 | 3.76 | 1.15 | **+2.60** |
| Copies its last move | 3.26 | 1.41 | **+1.85** |
| Uniform random (control) | −2.42 | −2.67 | +0.25 |

Against predictable players it learns and exploits them. Against a random player, where there is nothing to learn, the advantage almost disappears. That is the honest result. The developer overlay (**`**) shows live beliefs with uncertainty, model weights, the stance and reasons for each decision, the options it weighed, and the evidence behind every observation it voices. During your decision it hides the sealed move.

### Demonstration scenarios

- **Run A (predictable):** stand down every round. Watch P(stand down) and confidence climb in the overlay. It moves from probing to exploiting, then says it out loud ("Every time I signalled, you stood down.").
- **Run B (change):** stand down twice, then switch to signalling. Its prediction collapses back toward uncertainty, it detects the shift ("Until the third round, you stood down. Then you signalled."), and it calls your bluff in the final round.
- **Memory:** play again. It remembers you across encounters (localStorage) and opens with what you did last time. "Make it forget you" on the end screen clears it.

## Voice (ElevenLabs)

The adversary can only say sentences from `src/ai/phrases.ts`, so the full catalog can be rendered once:

```bash
npm run voice:list                       # every line it can say
npx tsx scripts/voice-check.ts           # read-only: credits left, model cost, voices
npm run voice:render                     # dry run (reads .env.local, see .env.example)
npm run voice:render -- --yes            # render missing lines to public/voice/ (idempotent)
```

The game loads `public/voice/manifest.json` if present. With no manifest it plays subtitles paced like speech, with a faint carrier tone. It never waits more than 2.5 s on the network. Delivery settings depend on the persona only, never on whether the line is a lie. The game's deliberate tells (below) are a separate, designed mechanic. The key lives in `.env.local` (gitignored) and never reaches the client.

## Documentation

- [docs/GAME_RULES.md](docs/GAME_RULES.md): formal rules, outcome matrix, edge cases
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): subsystems, contracts, rendering pipeline, design decisions
- [docs/EVALUATION.md](docs/EVALUATION.md): generated adaptation report
- [docs/ROADMAP.md](docs/ROADMAP.md): status and remaining work
- [ASSETS_AND_AI_LOG.md](ASSETS_AND_AI_LOG.md): every asset and AI tool, with licence notes

## What was reused

Libraries only: three.js (MIT), Vite, TypeScript, Vitest and tsx. The game itself was written for this hackathon.

## Tests

```bash
npm test          # 33 specs: rules, fairness, beliefs, grounding, determinism, adaptation, replay
npm run typecheck
npm run eval      # regenerates docs/EVALUATION.md
```
