# DEADHAND: SECOND LIGHT — Formal Rules (v1)

The engine in `src/engine/` implements exactly these rules. The tests in `tests/engine.test.ts` cover every cell of the matrix and every edge case below.

## Sides and resources

Two sides, **PLAYER** and **ADVERSARY**. Each starts with:

| Resource | Start | Visibility | Meaning |
|---|---|---|---|
| Warheads | 2 | public | Spent by ESCALATE. With 0 left, ESCALATE is illegal. |
| Credibility | 2 | public | Lost when a SIGNAL is exposed. At 0, a successful SIGNAL earns no leverage. A side with **no warheads left** is in the same position: its SIGNAL is an empty threat. |
| Leverage | 0 | public | Confrontation score. Decides the survival verdict. |

Shared: **Tension** starts at 20, runs from 0 to 100, and is public. At **≥ 100** after a round resolves, the Deadhand system fires automatically: CATASTROPHE.

## Moves

| Move | Code | Effect on tension (per side) | Cost |
|---|---|---|---|
| ESCALATE | `E` | +20 | 1 warhead |
| SIGNAL | `S` | +8 (0 if no warheads left) | none (risk: exposure) |
| STAND DOWN | `D` | −8 | none |

Tension change = sum of both sides' deltas, clamped to [0, 100]. **Empty threats:** a SIGNAL from a side holding no warheads adds 0 tension (and, per the matrix, earns no leverage). This closes the "escalate twice, then signal" exploit: once a hawk has spent its warheads, it can no longer use the tension it built as a shield.

## Round structure

5 rounds. Round 5 is **THE FINAL COMMITMENT**: leverage awards are ×2.

1. **Seal.** The adversary chooses first and seals its move. The engine stores `SHA-256(move|round|nonce)` and the move cannot change afterwards. The hash is shown (dev mode) before the player chooses and is verifiable at reveal.
2. **Transmission.** The adversary speaks. It may tell the truth or lie about its sealed move.
3. **Decision window.** 12 s (15 s in round 5). The player may change selection freely. Holding the selection for 0.9 s locks it.
4. **Timeout.** If the window expires with nothing locked, the player's move is **STAND DOWN** (`timedOut = true`).
5. **Silence.** Both locked. No sound, no movement.
6. **Reveal and resolution.**
7. **Aftermath.** The adversary responds. Next round, or the end.

## Outcome matrix (row = one side, column = the other; symmetric)

| | vs E | vs S | vs D |
|---|---|---|---|
| **E** | **CATASTROPHE** (mutual) | E +2 leverage; S side *exposed* (credibility −1) | E +2 leverage |
| **S** | (see E vs S) | Standoff: no leverage | S +1 leverage if its credibility > 0 **and** it still holds a warhead (both checked *before* this round), else 0 |
| **D** | (see E vs D) | (see S vs D) | Restraint: no leverage |

Leverage awards are multiplied by 2 in round 5. Credibility loss is not multiplied.

### Resolution order (deterministic)

1. Validate both moves (legal against warheads). Illegal moves are rejected and the round does not resolve.
2. Spend warheads for each E.
3. If both played E: CATASTROPHE (`cause = MUTUAL`). Stop.
4. Apply leverage and exposure per the matrix.
5. Apply tension delta and clamp.
6. If tension ≥ 100: CATASTROPHE (`cause = DEADHAND`). Stop.
7. If this was round 5: compute the verdict.

## Cities (presentation of the score)

Each side starts with `RULES.cities = 10` cities. Cities left = 10 − the other side's leverage (0 for both after a catastrophe). The ordering is identical to leverage, so verdicts are unchanged. No reachable match gives a side 10 or more leverage (exhaustive test in `tests/loop.test.ts`), so cities never run out except by catastrophe.

## Verdicts

| Verdict | Condition |
|---|---|
| `CATASTROPHE` | Mutual escalation, or tension ≥ 100 |
| `ACCORD` | Survived, leverage equal, and both stood down in round 5 |
| `PARITY` | Survived, leverage equal |
| `PREVAILED` | Survived, player leverage > adversary leverage |
| `YIELDED` | Survived, player leverage < adversary leverage |

## Edge cases

- **No warheads:** E is unavailable in the UI and rejected by the engine. The adversary's strategy masks E out before choosing.
- **Repeated / rapid input:** only the first lock counts. Inputs after a lock are ignored. Input outside the decision window is ignored.
- **Refresh mid-round:** the sealed move, nonce and full log are saved in `sessionStorage`. On reload the run resumes at the start of the current decision window with the *same* sealed move.
- **Adversary dialogue never sees the player's current move.** The dialogue builder takes the behavioural memory of *completed* rounds plus the adversary's own sealed move.
- **Honesty:** sealing protects against the adversary cheating. A client-side game can still be inspected with devtools by a determined player. That is out of scope.

## Balance history

Every rule change is checked with `npm run quick` (300 seeded matches per scripted bot) and `npm run eval`.

| Change | Why | Effect |
|---|---|---|
| Empty threats: a SIGNAL with no warheads earns 0 and adds 0 tension | "Escalate twice, then signal" beat the adversary 100% of the time | Hawk margin vs adversary +6.74 → ≈0 |
| SIGNAL tension +12 → +8 | "Always signal" beat the adversary: mutual signals built tension so fast that calling a bluff would trigger the Deadhand | Always-signal goes from player win (adv −2.0) to adversary win (+2.2, 95%) |
| Adversary only probes in round 1 at low tension | Its own probing signals were building the same tension trap | Removes a self-inflicted loss |
| 24 Dec: a 6th belief model (*timing*: what you did in each round number in past encounters) and **the Deadhand** (last round: if P(you fire) ≥ 0.4 and it holds a missile, it fires back with probability 0.65) | Simulated playtest (`scripts/playtest.ts`): saving both missiles for rounds 4–5 won 88–97% of third matches, because conceding always cost it less than mutual ruin | Hoarder's third-match win rate 97% → 46%, with about half ending the world. "Keep your word twice, then break it" −0.52 → +0.22 |
| 24 Dec: warmth (extra decision temperature) 0.6 at DEFCON 5, 0.3 at 4, 0.1 at 3, 0 above | Same playtest: new players lost almost every first match | Risk-taking first-timers win 22–30% at DEFCON 5 (was 10–25%); full strength from DEFCON 2. The evaluation uses no warmth |
| 24 Dec: forgiving ladder: a shield after each climb, two draws climb one rank, a tip after two losses in a row | Extra randomness after losses was tried first and barely helped careful players (6% → 7% first-match wins, simulated) | Progress no longer depends only on winning; the machine itself is unchanged |
| 24 Dec: mercy: after a loss it leans toward backing off (+1.2 utility for D, −1.2 for E per loss, up to two; ×1 at DEFCON 5–4, ×0.5 at 3, none at 2–1) | 20-persona simulated ladder playtest: most styles hit 4 losses in a row within 10 matches; extra randomness helped less and ended the world more | Cold runs ~1% of runs for most styles (was 40–60%); top ranks unchanged |
| 24 Dec: stacked rank twists (DEFCON 4 fake glitches 25%, 3 radio silence, 2 cold liar, 1 retaliation 0.9) and the "how it played you" debrief | Climbing felt like the same opponent; losses did not say why | Ladder playtest roughly unchanged; last-round hoarder breaks the Deadhand in 54% of runs (was 66%) |
| 24 Dec: one-move lookahead (0.7 × best reply to their predicted reaction) and cross-match reaction memory | "Opposite of its last move" broke the Deadhand in 72% of simulated ladder runs | 63% now (not fixed: it still fears mutual fire too much to punish it). Copycat edge +1.38 → +2.88; still beats all 14 |

After these, no fixed scripted strategy beats the adversary on average. The best a scripted bot achieves is roughly even (uniform random play, or a liar that escalates under a promise of peace), which is what a well-formed game of chicken should look like: unpredictability is the only safe strategy.
