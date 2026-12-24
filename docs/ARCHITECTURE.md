# Architecture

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
