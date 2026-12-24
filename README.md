# DEADHAND: SECOND LIGHT

*A three-minute cinematic psychological thriller. One colossal monolith. One adversary that learns how you think.*

Two sides. Five rounds. Each round you both choose in secret:

| | |
|---|---|
| **ESCALATE** | Commit a real warhead. You have two. |
| **SIGNAL** | Threaten with nothing behind it. |
| **STAND DOWN** | Put it down. Trust. |

The choices are revealed together. If you both escalate, nothing remains. If tension climbs too far, the Deadhand fires on its own.

**New here?** Before your first match you play a guided practice round: three short drills where you are told what the machine will do and play the one move that beats it, so each rule is learned by doing (Esc skips; add `?practice` to the URL to replay it). Every move also has plain words under it ("Fire for real", "Bluff", "Back off"). Point at a move to see exactly what it does.

**Each round, in order:**

1. **You speak first.** "I will stand down", "Mine is real", or nothing. True or not. It remembers whether you kept your word.
2. **It seals its move** having heard you (SHA-256 commitment, verified at the reveal), then answers, out of your record: *"You said that in the third round. You lied."* Sometimes it tells the truth.
3. **You commit.** Hover a move to see exactly what it does against each of its moves.
4. **Silence. Then the reveal**, explained in plain words. Real warheads erupt on the horizon and keep burning. Empty threats flare and die.

**Read it back.** Its lies leak. Each night it has one hidden *tell* (the light in the slit flickers, or it hesitates before speaking). It is right most of the time, not always. Catch it twice and it starts faking the tell on purpose, and tells you so. At the end it confesses what the tell was, so the next night you can play it better. A scripted bot that watches for the tell scores 2.7 points better per match than one that simply believes it.

**The mind duel.** Every round, before you choose, it **seals a guess of your move** (a separate SHA-256 commitment). At the reveal it opens the guess: *IT READ YOU* or *YOU FOOLED IT*. The HUD keeps count. The guess is the most likely move under the same belief it used to pick its own move, so if it reads you it usually beats you. Measured against scripted bots (200 matches each): it reads an always-back-off player 100% of the time, an always-bluff player 80%, a copycat 60%, and a random player 35% (chance is about 33%). Being hard to read is a real skill.

After every round it answers its own guess out loud: it gloats when it read you (*"I knew you would."* → *"Again. I knew."* → *"Three times now. I can see you."*), and admits it when you fooled it (*"You surprised me."* → *"Again you surprised me. I am adjusting."*). A low sting plays on a read, and its slit flares like an eye opening. At the end it tells you how often it read you.

**Today's machine.** One daily match (Daily #1 = 23 Dec 2026). Everyone faces the same machine: same seed, no memory of anyone. The same moves give the same match, whoever plays them (tested), so results can be compared with friends. One try a day; the daily never moves your rank. It has its own greeting, its own share header (`DEADHAND DAILY #N`) and a daily streak. Press **D** on the title screen.

**The ladder.** You start at **DEFCON 5**. The ladder is forgiving. A win moves you up one and gives you a **shield**. A draw or peace counts too: **two draws move you up one**. A loss breaks your shield if you have one (you keep your rank); without a shield it moves you down one. You can never drop below DEFCON 5. After a loss it **eases off**: the next match it leans toward backing off (more after two losses in a row; full help at DEFCON 5–4, half at 3, none at 2 and 1, so the top stays hard). The debrief says so, and gives one plain tip when you never fired or have lost twice in a row. Win at DEFCON 1 and you **break the Deadhand**. The higher you climb, the less its lies leak: the tell rate is ×1.0 at DEFCON 5 and ×0.5 at DEFCON 1. **Every rank adds a twist** (they stack), shown on a card before the first round: DEFCON 4 *fake glitches* (a quarter of its true claims glitch too, so a glitch is a clue, not proof); DEFCON 3 *radio silence* (one round a match, fixed by the seed, it makes no claim at all); DEFCON 2 *a cold liar* (its lies barely glitch); DEFCON 1 *the Deadhand is awake* (last-round retaliation 0.9 instead of 0.65). **How it played you:** the debrief names the round its sealed guess hurt you most ("Round III: it guessed you would back off, so it chose to fire. It took 2 cities.") and one habit from its memory of you ("in round I you fired in 3 of 4 matches"). Both come only from what happened and what it stored. The title screen shows your rank, record, win streak, days in a row, and how often it reads you overall.

**Orders and classified files.** There are always three open orders: small, clear tasks such as *"Make its guess wrong once"*, *"Catch its bluff: fire when it only signals"* or *"Win while it reads you once or less"*. There are 12 orders, from easiest to hardest, and each one teaches a real skill. They show on the title screen and in a box on the left during play, and an order ticks off with a sound the moment you earn it. Each order you finish unlocks the next of 12 classified files. Together they tell the machine's story in order, with a twist at the end, and each file types itself out on the end screen. Press **F** on the title to read the ones you have opened. Orders are checked against what really happened in the match (engine history, your declarations, its sealed guesses). A test plays 600 random matches to prove every order can be completed. The files are text only, not voiced.

**So close.** After a loss or a draw, the end screen replays the match through the real engine and names the single move that would have won it: *"In round IV, ESCALATE instead of STAND DOWN would have won it 5–3 (if it had played the same)."* Press **Enter** to go straight back in. Replays skip the title, and you can hold Space to skip the ending.

**Nights and sharing.** It remembers you between visits (localStorage): what you did last time, and whether you keep your word. The result you can share gives nothing away about how to beat it:
```
DEADHAND · DEFCON 3 · It won · cities 5–6
⬜🟥🟧🟥⬜
👁✖👁👁✖  it read me 3/5
I lied 3× · it lied 4× · caught its tell 2×
```

**Cities.** Each side has **10 cities**, glowing on its stretch of the horizon: yours to the left, its to the right. Every point the other side scores puts one of your cities out. It stutters, cracks and goes dark for the rest of the match, and the HUD shows the lights left. A catastrophe blacks out both skylines, city by city. An exhaustive search of every possible match shows no side can score more than 9, so **only a catastrophe takes every city**. Whoever has more cities left after five rounds wins. That is exactly the same as having more points, which the engine still keeps.

**Scoring.** In points (the engine's *leverage*; round five counts double):

| You \ It | ESCALATE | SIGNAL | STAND DOWN |
|---|---|---|---|
| **ESCALATE** | catastrophe | you +2, its bluff exposed | you +2 |
| **SIGNAL** | it +2, your bluff exposed | nothing | you +1* |
| **STAND DOWN** | it +2 | it +1* | nothing |

\*Only while the bluffer still has credibility (lost when exposed) **and** a warhead left. Tension: +20 per escalation, +8 per signal, −8 per stand-down; at 100 the Deadhand fires. Full rules: [docs/GAME_RULES.md](docs/GAME_RULES.md).

Built for the **Starfield Labs Ultimate AI Game Hackathon** (deadline 31 Jan 2027, 22:59 UTC). See [COMPETITION_INTELLIGENCE.md](COMPETITION_INTELLIGENCE.md).

## Play

- **Play it now:** https://soujas447.github.io/deadhand-second-light/ (free, no login, no key; best with headphones on a desktop browser)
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
| Pipeline: voice | **ElevenLabs** text-to-speech (`scripts/render-voice.ts`) | Pre-renders the adversary's entire vocabulary: **292 lines, rendered 23 Dec 2026** with the voice *River* on `eleven_v4_turbo` (6,530 credits in total). One voice, three persona deliveries. Judges hear it with no key and no network calls to ElevenLabs. |
| In the game: the adversary | Original probabilistic AI (no runtime LLM) | Behavioural memory, a 6-model Bayesian belief system with explicit uncertainty (including whether *you* keep your word), an expected-utility strategy over (move × spoken claim), state-driven character evolution, and dialogue grounded in recorded evidence. |
| In the game: art, sound, music | Procedural, generated in code | Every texture, the terrain, the monolith, the sky, the score and every sound effect are synthesised at runtime. There are no third-party assets. |

### Is the adversary actually adaptive? Measured, not claimed

`npm run eval` plays 500 seeded matches per scripted player type against the adaptive adversary and against a **baseline with the same rules and utility but no memory**. From [docs/EVALUATION.md](docs/EVALUATION.md):

| Player type | Adaptive | Baseline | Δ |
|---|---|---|---|
| Always stands down | 6.79 | 4.81 | **+1.98** |
| Trusts what it says | 4.70 | 2.46 | **+2.24** |
| Changes strategy after round 2 | 4.79 | 1.42 | **+3.36** |
| Swears "mine is real", only bluffs | 1.49 | −1.74 | **+3.23** |
| Copies its last move | 4.44 | 1.56 | **+2.88** |
| Uniform random (control) | −1.37 | −1.55 | +0.18 |
| Keeps its promise twice, then breaks it | 0.57 | −0.06 | +0.63 |

Score = its points − yours per match. Adaptation beats the memory-free baseline against **all 14** scripted players. Against a random player, where there is nothing to learn, the advantage almost disappears (+0.18, and it guesses the random player's move 37.0% of the time, close to the 33% chance level). That is what real learning should look like. The price: against a random player the world ends more often than with the baseline (20% vs 10%), because in the last round it will fire back rather than give in (see *The Deadhand* below). Until 24 Dec one player beat it (keep your word twice, then break it: −0.52); that is now +0.63. Since 24 Dec it also thinks **one move ahead**: it stores how you react to each of its moves (across matches) and weighs what its move now will make you do next round. That doubled its edge on copycat players (+1.38 → +2.88) and cost a little against the simplest bots.

**Simulated playtest (not human players).** `npx tsx scripts/playtest.ts` runs ten made-up first-time personas (scared, button-masher, honest, sneaky, copycat, gamer…) against the real machine. It found the game's worst exploit: save both missiles for rounds 4 and 5. The machine always found giving in cheaper than mutual ruin, so by the third match the hoarder won **88–97%**. Two changes fixed it: a sixth belief model that remembers *when* you play what (round by round, across encounters), and **the Deadhand**: in the last round, when it expects you to fire and still holds a missile, it fires back about two times in three, even though that is irrational for it. That is what makes the threat real. The hoarder now wins 40% of third matches and ends the world in about half. The same run showed new players losing almost every first match, so at DEFCON 5 the machine now chooses with extra randomness (it tightens as you climb): risk-taking first-timers now win 23–34% and lose 28–61%. Passive players (always back off, always honest) still lose: backing off never scores.

**Simulated ladder playtest (not human players).** `npx tsx scripts/ladder-playtest.ts` plays twenty more personas through ten matches in a row each (100 runs per persona), with the real ladder and the machine's memory carried between matches; some personas learn from losses, some tilt. Results are in [docs/LADDER_PLAYTEST.md](docs/LADDER_PLAYTEST.md). The first run flagged 15 of 20: most styles hit **four losses in a row** within ten matches. Leaning the machine toward backing off after a loss cut that to about 1% of runs for most styles (extra randomness was tried first and helped less, because it also fired more). Still flagged, honestly: players who never fire stay stuck (AFK Ari never climbs in 35% of runs); two exploits climb too fast (always do the opposite of its last move; stay quiet, then fire in the last round), the second ending the world in about 40% of matches.

The developer overlay (**`**) shows live beliefs with uncertainty, model weights, the stance and reasons for each decision, the options it weighed, and the evidence behind every observation it voices. During your decision it hides the sealed move.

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
- [docs/submission/](docs/submission/SUBMISSION.md): the hackathon submission kit: form text, cover image, PDF deck and video script. The cover and deck use real in-game frames, captured with `scripts/shots.mjs` (headless Chromium, no extra packages).

## What was reused

Libraries only: three.js (MIT), Vite, TypeScript, Vitest and tsx. The game itself was written for this hackathon.

## Tests

```bash
npm test          # 72 tests: rules, fairness, beliefs, grounding, determinism, adaptation, replay, ladder, daily, cities, orders
npm run typecheck
npm run eval      # regenerates docs/EVALUATION.md
```
