# Architecture

This file covers both modes. **DEADHAND: HEAT** (the default, `src/heat/`) comes first; the classic duel (`?classic`) follows from *The classic duel* below.

## DEADHAND: HEAT

A getaway against a police AI that learns how you escape. Every module has one job; the AI modules have no rendering, sound or DOM in them, so the whole decision loop runs headless in tests and simulations.

```mermaid
flowchart LR
  subgraph AI["Police AI: pure TypeScript, no three.js, no DOM"]
    BR[brain.ts<br/>memory · 5 habit ideas, each weighted by<br/>how well it predicted you · bluff model ·<br/>explain]
    MI[mind.ts<br/>one chase: heading read → commit →<br/>bluff call → send cars · returns events]
  end
  subgraph World["Simulation"]
    CI[city.ts<br/>grid, exits, walls, barriers]
    CA[car.ts<br/>arcade car physics]
    CO[cop.ts<br/>police driving: chase · PIT · cut-off]
    TR[traffic.ts<br/>civilian cars]
    DM[damage.ts<br/>crash damage by severity]
  end
  subgraph Show["Presentation"]
    HE[heat.ts<br/>game loop · phases · HUD ·<br/>turns AI events into slams, radio, cars]
    OV[overlay.ts<br/>minimap · high-contrast markers ·<br/>speed lines, from a snapshot]
    MN[menu.ts<br/>menu HTML · setting changes]
    SC[scene.ts<br/>three.js city · wet-road mirror ·<br/>quality ladder · car LOD]
    SX[textures.ts · carshape.ts ·<br/>geometry.ts · grade.ts · models.ts<br/>procedural art, bodies, grade shader,<br/>compressed model loading]
    SO[sound.ts<br/>engine · siren · radio chain · mix]
    RA[radio.ts<br/>fixed line list → ElevenLabs files]
    AC[access.ts<br/>settings · key remap · controller]
    TO[touch.ts<br/>on-screen buttons → game keys]
    CR[crew.ts<br/>8 hires · offer 3 · mods]
    OR[orders.ts<br/>3 goals a night · checked<br/>against escape facts]
    RV[rivalry.ts<br/>its hit rate per night ·<br/>next night's bet]
  end
  BR -- predict: sealed plan before you move --> HE
  HE -- what police can see --> MI
  BR --> MI
  MI -- callBluff / send / bit events --> HE
  HE -- escape: learn + learnFeint --> BR
  CI --> CA --> CO
  HE --> SC
  SX --> SC
  HE --> SO
  RA --> HE
  AC --> HE
  TO -- keydown / keyup --> HE
  HE -- snapshot --> OV
  MN --> HE
  CR -- mods: sight, armor, nitro, bait --> HE
  CR -- settle, blindBluff --> MI
  HE -- escape facts --> OR
  BR -- explain, bluffRate --> RV
  HE -- calls, right per night --> RV
  SC --> DM
```

**The AI, level by level.**

| Level | Where | What it decides | Evidence it uses |
|---|---|---|---|
| 1. Prior | `brain.predict` | Where you will escape, before you move. Places roadblocks; the plan is sealed with SHA-256 and shown as a hash. | Your past escapes only (5 ideas: unpredictable, favourite exit, same as last time, distance rank, sequence), each weighted by its own prediction score. |
| 2. Heading | `brain.liveRead` via `mind.ts` | Which exit you are driving at, live. | What a police unit or helicopter can see: position and velocity. Out of sight, your last known move. |
| 3. Bluff | `brain.readBluff` via `mind.ts` | Whether the exit you look committed to is a fake, and where you will double back. | How often you faked before (bluff rate) and where you went (exact pairs plus turn pattern). |

The mind decides on its belief and shows a smoothed copy, so the screen reads like a mind changing while decisions never lag (a regression test covers this: `tests/mind.test.ts`). Before each bank, `brain.explain` gives the idea it trusts most and the evidence in plain words; the game shows it, logs it per bank, and the end screen shows how its read changed over the night.

**The crew.** `crew.ts` is data plus two pure functions: `offer(hired, rng)` gives three unhired specialists (at least one works on the AI) and `mods(crew)` folds the hires into one `Mods` record. The game reads only `Mods`; AI hires reach the mind as constructor options (`settle` delays the live read, `blindBluff` gives it an empty bluff file), so the mind still never knows the crew exists. Tested in `tests/crew.test.ts`, including that STATIC really stops a habitual faker being called.

**Contracts.** `HeatMemory` (brain.ts) is the only thing kept between visits (localStorage, validated on load; new fields are optional so old files still load). `MindEvent` (mind.ts) is the only way live decisions reach the game. `Access` (access.ts) is validated field by field on load.

**Measured, not claimed.** `scripts/heat-eval.ts` (roadblocks vs random police) and `scripts/bluff-eval.ts` (bluff-aware vs plain read) play SIMULATED drivers through the real brain; results in `docs/HEAT_EVAL.md` and `docs/bluff-eval.md`.

**Performance.** `scene.ts` has a 9-step quality ladder (mirror cars and resolution, grade extras, mirror off, then render resolution). `main.ts` runs a two-way frame governor over 1.5 s windows, with a one-minute ceiling after a failed step up so it does not flicker. Far cars drop their detail parts and leave the mirror.

**Tests.** `tests/heat.test.ts`, `bluff.test.ts`, `explain.test.ts`, `mind.test.ts`, `crew.test.ts`, `heat-orders.test.ts`, `rivalry.test.ts`, `critic-fixes.test.ts`, `unpack.test.ts`, `menu.test.ts`, `touch.test.ts`, `damage.test.ts`, `access.test.ts`.

## The classic duel

DEADHAND: SECOND LIGHT is a static web app: Vite, TypeScript (strict) and three.js on WebGL2. No server is required to play. Every subsystem has one job and a typed contract, and **the engine is the only authority** over moves, inventory and outcomes.

```mermaid
flowchart LR
  subgraph Authority
    ENG[engine/<br/>pure state machine<br/>rules · outcome matrix · seals]
  end
  subgraph Adversary["ai/ — the adversary"]
    MEM[memory.ts<br/>structured behavioural memory]
    BEL[beliefs.ts<br/>6 Dirichlet models,<br/>Bayesian model averaging]
    STR[strategy.ts<br/>expected utility over<br/>move × claim, one-move lookahead,<br/>explicit stances]
    PER[persona.ts<br/>DIPLOMAT→ANALYST→WITNESS]
    OBS[observations.ts<br/>grounded facts + evidence]
    PHR[phrases.ts<br/>enumerable vocabulary]
    PRO[profile.ts<br/>cross-encounter memory]
  end
  subgraph Presentation
    DIR[director/<br/>3-minute sequencing,<br/>signals, refresh replay]
    VIS[render/visualDirector<br/>state → light, haze, grade]
    WLD[render/world + pipeline<br/>HDR · height fog · shafts ·<br/>bloom · ACES · grade]
    AUD[audio/audioDirector<br/>ambience · score · SFX · silence]
    VOI[audio/voice<br/>ElevenLabs files → subtitles fallback]
    UI[ui/ — typography, commitment,<br/>reveal, dev overlay]
  end
  ENG -- completed rounds only --> MEM
  PRO --> MEM
  MEM --> BEL --> STR
  PER --> STR
  STR -- sealed move + claim --> DIR
  MEM --> OBS --> PHR --> DIR
  DIR -- seal / resolve --> ENG
  DIR -- signals from revealed state --> VIS --> WLD
  DIR --> AUD
  DIR --> VOI
  DIR --> UI
```

## Contracts

| Module | Input | Output | Must never |
|---|---|---|---|
| `engine/engine.ts` | `GameState`, sealed adversary move, `PlayerDecision` | new `GameState` + `RoundRecord` | mutate state, accept illegal moves, resolve out of order |
| `engine/commit.ts` | move, round, nonce | SHA-256 hex | — |
| `ai/memory.ts` | completed `RoundRecord[]`, own claim log, profile | `BehaviourMemory` | see the player's pending move (it is not an input) |
| `ai/beliefs.ts` | history, claims, profile, candidate claim, public warheads | `Belief` (p, sd, confidence, weights) | claim certainty: confidence is evidence-limited |
| `ai/strategy.ts` | public state, beliefs, persona, seeded RNG | `Decision` (move, claim, stance, reasons, options) | emit an illegal move (validated, throws) |
| `ai/observations.ts` | memory + history | `Observation[]` each with evidence rounds | state anything without a supporting record |
| `ai/adversary.ts` | engine state (READY) | sealed move, hash, lines, `RoundTrace` | change a sealed move; it has no API to do so |
| `director/signals.ts` | revealed state + claims | trust / suspicion / pressure / escalation 0..1 | use hidden information |
| `render/visualDirector.ts` | signals + dramatic phase | `VisualParams` target | randomise anything |
| `audio/voice.ts` | line text | playback or timed subtitles | block more than 2.5 s on the network |

## Why the adversary is not an LLM at runtime

The organisers warn that "pay-per-second does not survive judging" and that "judges must play free". So the adversary's **intelligence is local and deterministic**: beliefs, strategy and persona run in the browser at zero marginal cost and are reproducible from a seed. Generative AI is used where it is strongest and safest:

- **In the pipeline:** Claude Code (Claude Opus 5.5) wrote the code, shaders, tests and simulation harness. ElevenLabs renders the voice.
- **In the game:** the adaptive opponent is an AI system (probabilistic modelling plus decision theory). It is not a language model, and we say so.

The vocabulary is a *finite, enumerable* set of grounded sentences (264 lines, 12,292 characters). This gives three properties:

1. Every line can be pre-rendered by ElevenLabs once. There are no runtime API calls and no keys in the client.
2. It is impossible to hallucinate a claim about the player: observations are only emitted when their evidence condition holds, and `tests/ai.test.ts` asserts that cited rounds exist and precede the line.
3. The test suite proves that every line spoken in thousands of simulated games is in the rendered catalog.

An LLM rephrasing layer was considered and rejected for v1. It would need a server, a spending cap, latency budgets and output validation, and it would break pre-rendered voice. All of that buys variety the five-round format does not need.

## Fairness: commit-reveal

Before the player chooses, the adversary's move is sealed as `SHA-256(move | round | nonce)` and the hash is shown on screen. At reveal the client recomputes it and displays VERIFIED. The engine also refuses to resolve without a sealed move, and the adversary object has no method that changes a sealed move. Limitation, stated honestly: in a client-side game a determined player can read memory with devtools. The seal protects against the *adversary* cheating, not against the player.

## Determinism and recovery

The run is fully determined by `(seed, profile at start, player decisions)`. `director/session.ts` stores only that in `sessionStorage`. After a refresh the director replays deterministically. The round in progress gets **the same sealed move** (tested in `tests/director.test.ts`), so reloading cannot re-roll the adversary.

## Rendering pipeline (`render/pipeline.ts`)

1. **Scene** → HalfFloat MSAA target with depth texture. PBR materials, a low directional sun with PCF shadows, and a PMREM environment baked from the analytic sky every 3 s.
2. **Atmosphere pass.** The analytic sky is drawn for empty pixels. An exponential height-fog integral along each view ray, with sun and Second Light in-scattering. Screen-space light shafts march toward the active light through unoccluded sky (the slit casts them).
3. **Bloom.** Soft-knee threshold and a dual-filter down/up chain (4–6 levels).
4. **Final.** Exposure, ACES fitted tone map, lift/gamma/gain, split toning, saturation/contrast, heat shimmer (suspicion), chromatic fringe, elliptical vignette, film grain, 2.39:1 letterbox and fades.

Quality tiers (`high`/`medium`/`low`, or `?q=`) set MSAA, shadow map size, shaft samples, bloom levels, dust count and terrain density. A runtime governor lowers internal resolution if the 2-second median frame time exceeds 23 ms. It never changes game logic.

## Testing

- `npm test` runs 33 vitest specs: all 9 matrix cells, Deadhand, credibility, final multiplier, illegal and out-of-order transitions, immutability, seal verification, belief behaviour, the claim-conditional model, line-catalog closure, observation grounding, determinism, adaptive vs baseline, cross-encounter memory, replay determinism, signals and voice IDs.
- `npm run eval` writes `docs/EVALUATION.md`: 8 scripted bots × 500 seeded matches, adaptive vs non-adaptive.
- `npm run trace -- <bot>` prints a one-line trace per match for debugging.
