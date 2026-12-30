# SIMULATED critics and personas (29 Dec 2026)

**Nothing on this page comes from a real person.** The critics are AI agents asked to play invented reviewers. The personas are scripts. This pass is a way to find bugs and balance problems before human playtests. It is not a substitute for them. [PLAYTEST_GUIDE.md](PLAYTEST_GUIDE.md) is for the real thing.

## 100 SIMULATED critics

Four panels of 25 invented critics each read the code, the README and real screenshots: game design, use of AI, technical execution and architecture, and first-time players and accessibility. Each panel returned a ranked list of issues with file and line references. Every issue below was checked against the code before it was fixed. Their own average scores, also SIMULATED:

| Panel | Score they gave (SIMULATED) |
|---|---|
| Gameplay | 6.9 / 10 |
| Use of AI | 7.3 / 10 |
| Technical execution | 7.0 / 10 |
| Architecture and code | 6.5 / 10 |
| First-timers: "would play one more run" | 6.4 / 10 |

**Fixed (each traced in the code first):**

- One frame could both escape and bust or wreck the car. That stacked two screens with two key listeners, so a single Enter could skip a bank. `simulate()` now stops when the chase ends, and `escape()` only runs in a chase.
- Enter on BACK in settings closed the menu and also started a run.
- An error thrown in one frame stopped the render loop for good. The loop now schedules the next frame first and keeps running.
- An old or edited save could make `learn()` produce NaN. `isMemory()` now checks every number the brain reads; a bad file starts fresh.
- 8 of the 30 bank spots were less than 100 m from an exit. They gave 3-second getaways before the police mind could read anything. Banks are now at least 2.4 blocks (115 m) from every exit.
- On a coin-toss prior the escape slam said PREDICTION FAILED. It now says IT WAS GUESSING. Voice and screen used different confidence cut-offs (0.40 and 0.38); now there is one.
- When it named your exit but sent its car elsewhere, the slam said PREDICTION FAILED. It now says IT READ YOU · ITS CAR DID NOT.
- Two pieces of its reasoning contradicted each other on screen: "no idea beats a coin toss" right under "you took the Highway 8 of 11". The evidence line now says the habit broke lately.
- "75% SURE" was really a fake rate. It now reads "YOU FAKE 3 RUNS IN 4".
- The README said the sealed plan is "checked when you escape", but nothing checked it. The seal now also covers the prediction itself (the four percentages). The escape screen hashes it again and shows **✓ PLAN CHECKED … matches**.
- A judge could not see it learn inside one night. From bank 2 the file box shows **IT LEARNED · THE BRIDGE 7% → 34%**: the chance it gave your last exit then, and the chance it gives it now.
- The radio taunt used raw lifetime counts. It now names the idea the AI really trusts most, the same one the file box shows.
- With STATIC hired, the bluff call printed a bluff rate the AI was not using.
- The bet window used real time, so a pause ate it. It now counts game time, and gives 9 s instead of 6.5 s for a driver with fewer than 3 escapes. A new driver's first alarm also runs in slow motion for longer.
- The end screen was a wall: the button sat about two screens down on a laptop. The rivalry chart, the next-night bet and **PROVE IT WRONG** now come right after the score. Zero-value stats are hidden.
- Small HUD text, some of it 8.5–9.5 px with wide letter-spacing, now has a readable floor.
- The busted screen's police-file heading was dark red on dark red.
- Orders are no longer shown before a first-ever escape.
- The end screen now accepts Space too, like every other screen. The alarm is announced to screen readers.
- The WebGL context restore now reloads the page.

**Done in a follow-up (30 Dec):** one owner for screen keys in `heat.ts` (`panelKey`: a new screen replaces the old one, so two screens can never act on one key press); a roadblock always at a confident call (`planRoadblocks`); a live *IT READ YOU n OF m TONIGHT* counter; a name per bank; 7 voice lines that follow its mood.

**Done later (30 Dec):** analog touch steering; every gameplay timer stops on pause; a phone layout (landscape HUD, portrait pause); the lane arcade's 2D overlay is cached (13–17 → 34–38 fps headless).

## 100 SIMULATED personas

`scripts/sim/personas.js` plays the dev build in a headless browser with drawing switched off. Each persona has its own exit habit (favourite, nearest, farthest, rotate, repeat, avoid-last, random, or counter: the exit it gave least), a fake rate, a double-bluff rate, a speed, a call-your-shot rate, a crew preference, and whether it avoids roadblocks it can see. Each plays 3 nights (15 chases) from an empty police file.

**What is real and what is not.** The banks, the sealed prediction, roadblocks, the **real police mind** (commit, bluff call, cars sent), scoring, orders, crew, learning, the rivalry panel and the end screen are all the game's own code. The driving is not: each chase is a straight line from the bank toward the exit the persona is heading for, at an average speed. The real mind reads that position and heading. Crashes and busts are not modelled.

A first run, which drove with the game's autopilot, mostly measured how badly the autopilot drives: 182 of the catches were wall crashes. It did show **225 nights with 0 errors, 0 soft-locks and 0 stuck chases** in 4 parallel browsers.

**Results, 100 personas, 300 nights, 1,500 chases, 0 errors:**

| | Night 1 | Night 2 | Night 3 |
|---|---|---|---|
| Its top guess was your exit (coin toss is 25%) | 32% | 43% | 46% |
| Chance it gave the exit you really took | 0.28 | 0.35 | 0.39 |

| Habit | AI right | Habit | AI right |
|---|---|---|---|
| Always the farthest exit | 67% | Random (control) | 20% |
| Same as last time | 50% | Avoids its last exit | 28% |
| Nearest exit | 48% | Counter (exit it gave least) | 12% |
| Rotates | 45% | Favourite exit (80%) | 43% |

- **Fakes:** of 509 fakes, it sent a car in 88%, was faked out in 28%, and called the bluff in 27%. Honest drivers had a bluff wrongly called on 7% of chases.
- **Orders:** 55% of 900 orders were done. 11% of nights finished none and 16% finished all 3. Hardest: double bluff (19 of 35) and fake out on 2 banks (18 of 143).
- **Chase length:** median 16 s; none under 6 s (the bank fix).
- **Call your shot:** personas who always called scored 266k a night, against 167k for those who never called. That was with the new rule (×2 only where it gave the exit under 35%, else ×1.5). Before it was ×2 everywhere, and the gap was 278k against 167k. In the real game a call commits you to an exit and the roads may force a change. The sim charges nothing for that, so it overstates the gap.
- **Limit:** predictable personas scored as well as unpredictable ones. Being read costs you through roadblocks and cars sent to your exit, which lead to crashes and busts the sim does not model. Only human play can test that.

Reproduce: run `npm run dev`, then `SHOT_JS=scripts/sim/personas.js node scripts/shots.mjs js http://localhost:5173/ out.png > q0.out`. First replace `__FROM__`, `__TO__` and `__NIGHTS__` in a copy. Then run `python scripts/sim/analyze.py <dir with q0..q3.out>`.
