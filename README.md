# DEADHAND: SECOND LIGHT

*A night of bank jobs against a police AI that learns your getaways, and tells you so over the radio.*

### ▶ [PLAY IT NOW IN YOUR BROWSER](https://soujas447.github.io/deadhand-second-light/) · free, no install, no login

[![HEAT: a police AI studies every getaway you make and predicts your exit. Make it wrong.](public/og.png)](https://soujas447.github.io/deadhand-second-light/)

Desktop Chrome, Edge or Firefox, with headphones, works best. Phones: turn them sideways (so far tested in phone emulation only, not on a real phone). First load is about 16 MB, with a progress bar.

The main mode is **DEADHAND: HEAT**. You rob five banks in one night. After each job the police AI predicts which of the four exits out of the city you will use and puts roadblocks there. It learns only from your real getaways, so the way to win is to stop being predictable.

### The Mirror: catch yourself

One bank into the night, the game turns round. **The police AI takes your car and makes your getaway, driven only by its file on you**: your favourite exits, your patterns, your fakes. Now you are the police. You get one roadblock and one question: *where would you run?*

- Your twin's exit, its fake and its reason come from the same file and the same functions the police use against you ([src/heat/mirror.ts](src/heat/mirror.ts)). Nothing is scripted, and the result screen shows the odds and the evidence it used.
- **Catch it and you arrest that habit.** The police file really loses what it knew about that exit, so the next banks read you worse there. Predict yourself (your roadblock is at its exit) for $20,000, or stop it by hand for $10,000. If it gets away, the habit stays in your file.
- **CATCH YOURSELF, the streak** (press **C** on the title, after two escapes). Twin after twin until one gets away. Each is faster and harder to stop. From the third on **the twin also reads your roadblocks** and leans away from where you keep putting them, so you have to know where you run *and* where you think you run. Streaks of 2, 4, 7 and 10 earn new paint for your car. It never changes your police file.
- **DARE A FRIEND** (press **F**). Copies a link that carries your police file. Whoever opens it hunts *your* twin for three rounds and finds out how well they know you. There is no server: the file is in the part of the link after the `#`, which browsers do not send, and it holds driving counts only, no name. Links are checked strictly and anything malformed is ignored ([src/heat/dare.ts](src/heat/dare.ts)).
- What is new here and what is not: fighting a copy of yourself is not new (fighting and racing games have trained ghosts on players before). What we did not find in a short search, or in the 39 public entries for this hackathon we looked at, is a copy you beat by *predicting yourself*, where winning deletes that habit from the AI that hunts you.

Measured with SIMULATED players (`npx tsx scripts/mirror-eval.ts`): with the pursuer parked, so that only the roadblock can work, a player who knows their own habit caught the twin 76% (favourite exit) and 96% (nearest exit) of the time after 8 escapes, against 26% for a random player. Arresting the habit cut the file's odds on that exit from 62% to 20% and from 74% to 20%. In the streak, a hunter who always blocks the habit had the roadblock in the right place 63% of the time against a twin that does not read them, and 18% against the real one; a hunter who expects to be read got 45%. No real players have been measured yet.

### The Crowd: hide among yourselves

Bank 3. **Your own past getaways are on the road with you, all at once, in cars identical to yours.** The police know one of the eight is real, and not which. The rule of the night turns over: until now a habit got you caught, and now your habits are your disguise.

- The game records every getaway you drive. Up to four of those recordings come back, street by street, and the screen says which cars are *your drives* and which are *its guesses* (made up by the police model from your file to fill the seven places) ([src/heat/crowd.ts](src/heat/crowd.ts)).
- **Act like your past self.** Take streets you have taken (gold on the map), stay close to another you, and you blur in. Nitro, sliding, crashing, stopping or a street you never drove makes you stand out. The panel shows how likely the police think it is that each car is the real one, and why.
- **The light.** A recording cannot react, so the police test for that. Every few seconds the helicopter puts its light on you, with a warning first. Brake, use nitro, slide, crash or stop in it and they know. Hold your line and they believe you: $2,500, then $5,000, up to $10,000 a time, while the tests get longer and closer together and more police arrive. Leave now, or stay for one more? You lose the bag if they catch you.
- They chase whoever they suspect most. While that is you, all four gates are shut. While it is another you, the gates are open, and **every wrong arrest pays you $5,000**. Arrest all seven and they think they have you.
- The drive you just made joins the crowd next time. After three recorded getaways you can play it straight from the title (**H**).

Measured with SIMULATED players (`npx tsx scripts/crowd-eval.ts`, 50 drives each): on an old route, a driver who keeps braking for corners in the light reached an open gate 56% of the time, one who holds half of the lights 86%, and one who never flinches 98%. A calm driver on a new route got 20%, and nitro all the way 0%. Before the light was added, copying an old route was enough on its own (94%). No real players have been measured yet.

**How a bank job works:**

1. **Rob.** Drive to the bank. The alarm goes off. Over the radio the police AI says where it thinks you will go: *"Alarm. My projection: the Docks. Roadblock placed."* Its plan is sealed with SHA-256 before you move and checked when you escape.
2. **Call your shot.** For the first 6.5 seconds of the chase (9 s for a new driver; a pause does not use it up), press **1–4** to bet on the exit you will use. Escape there and the cash pays **×2** if the AI gave that exit under 35%, **×1.5** if it expected you there. Leave by any other exit and you lose a quarter of the bag, so a call is a real bet: it pays for committing early and costs you if the police make you change your mind. (Earlier versions paid ×2 everywhere and cost nothing on a miss, which made calling free money.)
3. **Get greedy?** The **hot bag** fills while the chase lasts, faster with every **manhunt level** (one more level every 20 s, I to V; each level adds a police car). Escape to bank it. Get busted or wrecked and you lose the bag.
4. **Trick the police.** Head for one exit until they commit (**THEY BIT**: slow motion and a nitro refill), then switch. Fooling the sealed prediction (**OUTSMARTED**) and baiting the live units (**BAITED**) each pay ×1.5.
   **Stunt chain:** near misses, drifts, close calls and takedowns landed within 4 s of each other stack a cash multiplier (×1.25 per stunt, up to ×3). A hard crash breaks the chain. Smashing a roadblock the AI placed breaks it too, and spills a fifth of the bag: its correct read costs you cash, not just car.
5. **Break their line of sight.** Police only chase what a unit or the helicopter beam can see. Out of sight for 2.5 s, they drive to where you were last seen, and their live read freezes on your last known move. Out of sight for 8 s, they lose you: one manhunt level comes off, and the units spread to the exits the AI predicts. The helicopter's searchlight hunts up the road toward the exit the AI now believes in, so you can watch its guess and slip out another way. Your bag only grows while they can see you.
   The police hunt as a pack. From manhunt II the nearest car tries a PIT: it lines up on your rear corner and spins you if it connects. The HUD warns you which side, and the car has to hold that spot for 0.7 s before it can spin you, so brake or swerve. After a spin you get 2.5 s in which you cannot be busted. Near you, no police car is faster than yours, so on a straight road skill wins; only cars far behind get a catch-up boost. From manhunt III a second car races to the crossing two blocks ahead and waits across the road.
6. **Escape all five** without being caught and the night ends **UNREADABLE**, with a $25,000 bonus. Get caught and the screen says **PREDICTED**: the AI read you. The end screen shows its record against you, for example *"The machine called your exit 1 of 3 times."*
   **One bail-out a night.** The first bust or wreck costs you the bag and a quarter of your banked cash, and you retry that bank (a wreck gets a spare car at 70%). The second one ends the night. Either way the screen says what went wrong and what to try. For example, *"83% of your damage came from walls. Brake into turns and slide with SPACE."* or *"A police car spun you, then they boxed you in..."*. The garage repair between banks (+40%) is shown on the escape screen, and the HUD warns **ENGINE CRITICAL** below 25%. R (reset) does nothing while police are within 25 m, so it can't be used to teleport out of a bust.

**The prediction is the star of the screen.** When the alarm goes off, the AI announces its call in big type (*"IT PREDICTS · THE DOCKS · 62% SURE · PLAN SEALED"*). During the chase, a large panel shows its top exit and how sure it is, in words (GUESSING, LEANING, CONFIDENT, CERTAIN). It flashes **RECALCULATING** when it changes its mind, and shows **FOOLED** when its units are at the wrong exit. Escaping by another exit slams **PREDICTION FAILED**.

**Accessibility.**
- **Pause and quit.** Esc, P or the on-screen button pauses: resume, restart the night, or quit to title. Switching to another window pauses the game too.
- **Settings**, on the title screen (O) and in the pause menu, saved between visits:
  - **sound**: main volume, plus separate music, effects and police voice levels. The radio's words are always on screen too.
  - **sound guide**: a soft ping from where to drive (the bank, then the nearest exit not known to be blocked). It pans left or right, pings high when the goal is ahead and low when it is behind, and gets faster as you get close.
  - **high contrast**: the city turns grey and dim. Bold markers go on top: yellow diamonds for police (also on the bottom edge when one is close behind you), white crosses for roadblocks you have seen, and a cyan ring with the name and distance of your goal.
  - **auto throttle**: the car drives forward by itself, so you only steer, for one hand or a weak grip. Braking still works.
  - **calm flashing lights**: police strobes slow from 8 to 1.5 a second, and lightning and impact flashes are off. This is for photosensitive players, and the title screen warns about flashing lights.
  - **calm camera**: no shake, blur, speed lines or grain
  - **game speed** 100, 85, 70 or 55%
  - **text size** 100, 120 or 140%
  If the system asks for reduced motion, both calm options start on.
- **Mouse, touch and controllers.** Every screen has real buttons, with a visible focus ring and at least 44 px targets, so mouse, touch and keyboard all work. Controllers work too: stick to steer, RT/LT for throttle and brake, A to drift, X/RB for nitro, Y for ghost, the D-pad to call your shot, and Start to pause.
- **Fits short windows.** The screens scroll instead of cutting off.
- **Your own keys.** In settings, click an action and press a key. If another action had that key, the two swap. On-screen hints show your keys. Menu keys (Esc, Enter, P, O, arrows, 1–4) can't be taken.
- **Screen readers.** Two hidden live regions read out what matters while you drive: the big messages (warnings are urgent), the police radio, the first "keep moving" bust warning, and the AI's prediction when it changes (at most once every 4 s). Every menu button has a spoken label.
- **Where the ideas come from.** We studied how professional games handle accessibility and rebuilt the ideas for this game: slower game speed and driving assists (as in Forza Horizon 5), a high-contrast view and sound-based navigation (as in The Last of Us Part II), and separate volume levels and text size (the Xbox Accessibility Guidelines). No code or assets came from them.
- **Screen readers, part 2.** Screens that have faded out and the hidden HUD are removed from what screen readers see, and menus take keyboard focus when they open and give it back when they close.
- **Colour-blind check.** We simulated deuteranopia and protanopia on real screenshots. Key information never relies on colour alone: the prediction has names and percentages, and the seen/hidden status has words and an icon. Police on the minimap were hard to see, so they are now outlined diamonds that stand out by shape and brightness (and stop blinking with calm lights). Big red messages use a brighter red on a dark band.

**The voice.** The police AI talks on a filtered radio: 62 lines pre-rendered with ElevenLabs. Its mood follows the night's real score: smug while it keeps reading you (*"Three for three. I know this route better than you do."*), rattled when it never does (*"Three banks and I still cannot read you. Rewriting your file."*). It names your habits (*"You always run for the Docks."*), calls your bluff (*"That run at the Tunnel is a fake. I have seen it before."*), reacts when you fool it (*"Not the Docks... Recalculating. All units, turn around!"*) and calls the bust.

**Daily heist.** Press **D** on the title screen: the same city for everyone that day, against a police AI with a fresh file, so scores can be compared. It never touches your own police file.

Built for the **Starfield Labs Ultimate AI Game Hackathon** (deadline 31 Jan 2027, 22:59 UTC). See [COMPETITION_INTELLIGENCE.md](COMPETITION_INTELLIGENCE.md).

## Play

- **Play it now:** https://soujas447.github.io/deadhand-second-light/ (free, no login, no key; best with headphones on a desktop browser)
- **Run locally:** Node 20+.
  ```bash
  npm install
  npm run dev        # http://localhost:5173
  npm run build      # static site in dist/ (HTTPS recommended for SHA-256 seals)
  ```
- **Controls (HEAT):** **W A S D** or the arrow keys to drive, **Space** to drift, **1–4** to call your shot, **Shift** for the shockwave when nitro is full, **E** for GHOST, **R** to reset the car, **M** to mute. **Enter** starts a night, **D** starts the daily heist.
- **Touch (phones, tablets):** an analog steering pad under the left thumb (straight in the middle, more lock the further you slide), GAS, BRAKE, DRIFT, NITRO, GHOST and RESET under the right; tap an exit name to call your shot. Hints switch to the button names. Played sideways (landscape): the HUD shrinks to fit and the AI's live guess becomes one line under the radio; held upright, the game pauses and asks you to turn the phone. Checked in headless Chrome at 844×390 and 390×844 with touch emulation, not yet on a real phone.
- **Tonight's orders:** three optional goals each night, paid as a bonus, most of them only possible by playing the AI: fake out its car, escape by an exit it gave under 20%, beat a bluff call, use three different exits. They teach the AI's systems by giving a reason to try them. Bluff orders only appear once its file shows you faking.
- **The score with the machine, live:** from your first escape the HUD shows *IT READ YOU 1 OF 2 TONIGHT*, so you can watch it catch up (or not) inside one night. When it is confident (40% or more), a roadblock always stands at the exit it names; when it is guessing, its roadblocks are sampled. Each of the 5 banks of a night has its own name and sign.
- **You vs the machine:** the end screen keeps a record of your last 8 nights: how often the AI's sealed top guess matched the exit you really took, one bar per night against a 25% coin-toss line, and whether it is learning you or losing you. Below it, what it will bet on next night, taken from its real file (for example "IT WILL BET YOU ARE FAKING · YOU FAKE 3 RUNS IN 4"; rates are said as rates, not as certainty). The button then reads PROVE IT WRONG. Every number comes from stored play; nothing is staged. Not shown in the daily heist, which starts everyone with an empty file.
- **The crew:** after each bank you hire one of three specialists for the rest of the night. Most of them work on the police AI: GHOSTWIRE delays its live read 3 s, INSIDE MAN leaks its roadblocks at the alarm, STATIC wipes its bluff file for the night, THE LIAR doubles the fake-out bonus. Others change the car (SHADOW, SCOUT, MECHANIC, BIG TANK). Every offer has at least one that works on the AI, so each night is a different fight with the same mind. Press **1–3** or click a card.
- **Other modes:** `?classic` plays the original five-round duel against the machine (described further down), `?lanes` plays the lane arcade.
- Requires WebGL2: any current Chrome, Edge, Firefox or Safari. The first load downloads about 22 MB (car models, textures and voice; models are meshopt-compressed with WebP textures).

## How AI is used

| Where | Tool / model | What it did |
|---|---|---|
| Pipeline: engineering | **Claude Code** (Claude Opus 5.5 and 5.6) | Designed and wrote the game logic, police AI, renderer, shaders, audio, UI, tests, simulation harness and docs, and iterated on visuals by inspecting rendered screenshots. |
| Pipeline: voice | **ElevenLabs** text-to-speech (`scripts/render-voice.ts`) | Pre-rendered every line the game can say: **62 police-radio lines for HEAT** (46 on 28 Dec, 7 mood lines on 30 Dec 2026, 3 for The Mirror and 6 for The Crowd on 2 Jan 2027, `--heat`) and **292 lines for the classic duel** (23 Dec 2026). Voice *River*, model `eleven_v4_turbo`, about 8,000 credits in total. Judges hear it with no key and no calls to ElevenLabs. |
| In the game: the police AI (HEAT) | Original probabilistic model, no runtime LLM (`src/heat/brain.ts`) | Before each chase it weighs five ideas about you (unpredictable, favourite exit, same as last time, nearest exit, a pattern), each scored by how well it predicted you before it saw the answer. It blocks the most likely exits, seals that plan with SHA-256, then reads the direction you drive and sends units live. A second level of reasoning models **bluffing**: it remembers which exit you seemed to head for and which one you really took, learns how often you fake and where you double back to, and once you look committed it weighs "this is a fake" by that rate (it can call your bluff on screen and on the radio, and a double bluff beats it). Before each bank it shows its file on you: the idea it trusts most, the evidence in plain words, where it leans for this bank, and your bluff rate. After every escape a **replay of its mind** (`src/heat/replay.ts`) shows your route coloured by the exit it believed you were heading for at each moment, its odds for all four exits over the chase (with the moment it sent a car, called your bluff or bit), and one plain sentence: how long its best guess was right, how often it changed its mind, and its surest moment. The end screen shows how it read you, bank by bank. All live decisions live in `src/heat/mind.ts`, which has no graphics or sound in it and is tested headless. Units only know what they can see (line of sight). When they lose you, the AI's prediction decides where they search. Its memory is kept between visits (localStorage). |
| In the game: the adversary (classic) | Original probabilistic AI, no runtime LLM (`src/ai/`) | A 6-model Bayesian belief system, an expected-utility strategy and dialogue built from what you actually did. Details below. |

### Does the police AI really learn? Measured, not claimed

`npx tsx scripts/heat-eval.ts` plays **SIMULATED** players (scripts, not people) against the learning police and against police that block at random. "Blocked" means the exit the player chose had the roadblock. From [docs/HEAT_EVAL.md](docs/HEAT_EVAL.md):

| Simulated player | Random police | Learning police |
|---|---|---|
| Favourite exit (Docks 80%) | 25% | **61%** |
| Always the nearest exit | 24% | **76%** |
| Same as last time (75%) | 25% | **60%** |
| Rotates Bridge → Tunnel → Docks → Highway | 25% | **48%** |
| Nearest or 2nd nearest | 25% | 37% |
| Avoids last exit, else random | 26% | 27% |
| Random (control) | 26% | 26% |

Against habits it blocks you far more often than chance; against a random player, where there is nothing to learn, it does no better than random. No human playtests have been run yet.

### 100 SIMULATED critics and 100 SIMULATED personas

Before real playtests, we ran a SIMULATED pass: 100 invented critics (AI agents, in 4 panels) and 100 scripted personas playing 300 nights through the game's real police mind and scoring. It found and fixed real bugs: an escape and a bust could resolve in the same frame; BACK in settings started a run; one error froze the loop; 3-second banks. It also fixed unclear AI text and one balance problem: calling your shot was a free ×2. Across 3 nights from an empty file, the AI's top guess matched the persona's exit **32% → 43% → 46%** of the time, against 20% for random personas (coin toss: 25%). Driving was not simulated. Full write-up, limits and how to reproduce: [docs/SIMULATED_PASS.md](docs/SIMULATED_PASS.md). **None of it is human feedback.** The deployment was also reviewed: 50 SIMULATED deployment critiques, each checked on the live site ([docs/DEPLOYMENT_CRITIQUE.md](docs/DEPLOYMENT_CRITIQUE.md)). Each deploy is now verified live by the pipeline itself. A second SIMULATED pass, 100 game-design critiques from 10 angles, each checked against the code with a verdict (fixed, already in, rejected with a reason, or open): [docs/DESIGN_CRITIQUE.md](docs/DESIGN_CRITIQUE.md). It found that calling your exit cost nothing on a miss (now ×0.75), that losing taught you the least (the AI replay now shows on bust screens too), and one limit we measured but could not fix: a player who always takes the exit it rates lowest stays near chance against it, so the live chase, not the sealed guess, is what stops that player. A third SIMULATED pass: 200 scripted personas played 600 nights (3,000 chases, 0 errors) through the real police mind and scoring, and each wrote a critique from its own numbers: [docs/PERSONAS_200.md](docs/PERSONAS_200.md). Its top finding was that being read by the AI cost almost nothing (smashing its roadblock even paid a stunt bonus). A smashed roadblock now spills a fifth of the bag, and the result screen says how to beat the habit it trusts most. On the same 50 personas, the score gap between the easily read and the hard to read grew from 11% to 25%.

### Does it really read bluffs? Measured, not claimed

`npx tsx scripts/bluff-eval.ts` plays **SIMULATED** drivers who look committed to one exit and then either go through or double back. The police send one car to the exit their read names. Score: how often that car goes to the exit the driver really took. Plain = the heading read alone (the brain before this layer). From [docs/bluff-eval.md](docs/bluff-eval.md):

| Simulated driver | Plain read | Bluff-aware read | Chases 7–12 |
|---|---|---|---|
| Honest (goes where it looks) | 100% | 100% | 100% → 100% |
| Fakes 70%, always to the opposite exit | 30% | **49%** | 30% → **55%** |
| Fakes 70%, to a random other exit | 30% | 29% | 29% → 28% |
| Fakes 40%, to the next exit round | 59% | 58% | 59% → 59% |
| Double-bluffer (fakes 50%, random other) | 50% | 48% | 49% → 48% |

It learns a fake that has a pattern, and costs honest drivers nothing. Where a fake has no pattern there is nothing to learn, and it stays within 2 points of the plain read. We kept it slow to believe you bluff on purpose: a quicker setting caught pattern fakers sooner (61%) but misread double-bluffers (44%). Unit tests: `tests/bluff.test.ts`.

## Voice (ElevenLabs)

Every line the game can say comes from a fixed list (`src/heat/radio.ts` for HEAT, `src/ai/phrases.ts` for the classic duel), so the whole list is rendered once:

```bash
npx tsx scripts/voice-check.ts                     # read-only: credits left, voices
npx tsx scripts/render-voice.ts --heat             # dry run for the HEAT radio lines
npx tsx scripts/render-voice.ts --heat --yes       # render missing lines to public/voice/heat/
npm run voice:render -- --yes                      # classic duel lines to public/voice/
```

In HEAT the lines play through a radio filter (band-pass, light distortion, squelch clicks). If the audio is missing, the lines still show as text. The key lives in `.env.local` (gitignored) and never reaches the browser.

## Graphics and third-party assets

The city, buildings, interiors seen through windows, road paint, lights and the post-processing grade are built in code. The look aims at a night-time film still: smoky haze lit by sodium lamps, a visible light shaft under every street lamp (it fades out near the camera), wide soft glow, blue anamorphic streaks from bright lights, teal shadows and warm highlights, crushed but slightly lifted film blacks, and grain. Measured on the same Intel UHD laptop it costs no frames we could measure (20–31 fps before and after, the same noisy range). These assets come from others and are credited in the game and in the files below:

- **Textures and light probe:** Poly Haven (asphalt, concrete, red brick, the *Potsdamer Platz* HDRI), **CC0**. See [public/textures/CREDITS.txt](public/textures/CREDITS.txt).
- **City buildings:** three brick buildings from Quaternius's *Downtown City MegaKit*, **CC0**, placed along the low-rise streets (full detail near the camera, a baked picture on a box further away). The other mid-rise buildings and the shopfronts under the towers are assembled in code from the same kit's 29 modular pieces (CC0), with shop signs drawn in code. Each window shows a room with depth, using our own interior-mapping shader on the kit's room pictures.
- **Car models:** the hero car (*V12 Goblin* by ollitei) and the police and traffic cars (by Daniel Zhabotinsky), from Sketchfab, **CC BY 4.0**, repainted and reworked. See [public/models/CREDITS.txt](public/models/CREDITS.txt).

**Crash damage** (`src/heat/damage.ts`) works on the car models themselves, not on swapped-in damaged versions. Each hit pushes a dent into the mesh where the car was struck. How deep and wide the dent is depends on the impact speed: a scrape at 8 m/s, a crumpled corner past 30. The panel buckles in smooth folds, and the normals are bent so the dent shows in reflections. Paint scrapes to primer and bare metal in streaks along the car, and goes black with soot when a spot is hit again. Hard hits throw off panel shards, trim and glass, which bounce and settle on the road. Damage adds up over a run. The engine steams below 60% health, smokes black below 40%, and sparks fire below 22%. The garage between jobs repairs about half of it. Police cars dent the same way, and a written-off cop folds in at the front.

**Smooth on weak machines** (`TIERS` in `src/heat/scene.ts`, governor in `src/main.ts`). The game picks one of 9 quality steps and keeps adjusting while you play:
- **Order of cuts.** Each step down first gives up what you notice least for the most time saved: fewer cars and less detail in the wet-road mirror, then lower mirror resolution, then the 14-tap light streaks and colour fringe in the grade, then the mirror itself. Screen resolution comes last.
- **How it adjusts.** Every 1.5 s it reads the median frame time. Above 20.5 ms (under ~49 fps) it steps down, two steps if very slow. After 6 s of steady 60 fps it tries one step up. If that step is slow at once, it becomes the ceiling for a minute, so the picture does not keep flipping between two steps.
- **Starting point.** Integrated and mobile GPUs start a few steps down.
- **Car detail by distance.** Far cars hide parts you cannot see from behind at range (underbody, interior, plates, badges, about half of each car's triangles) and drop out of the mirror.
- **Fewer lights, fewer passes.** Every lit pixel loops over every real-time light. The hero's tail lamp (7 m reach) is lit in the road shader only, with three.js's own point-light maths, and the two police lights are one light switching red/blue with the bar. Tone mapping and sRGB are done inside the colour grade, which removes a whole full-screen pass.
- **Measured.** In Chrome on an Intel UHD laptop (1536×674 at 125%), on one frozen frame: 57 ms at the top step, 28 ms with the mirror off, 17 ms at the lowest. This GPU's speed also changed 3–4× between runs on the same machine, which is why the governor keeps adapting instead of choosing once.
- **Measured again (29 Dec 2026)**, after compressing the models: 30 fps while driving at 1920×1080 in headless Chromium on the same Intel UHD GPU. In the same laptop's everyday Chrome, with a browser-automation debugger attached, it read 8–9 fps; that number is not representative, but it shows why the quality ladder matters on weak GPUs.

No assets from any existing game. No real car brands.

---

## The classic duel (`?classic`)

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


### Is the classic adversary actually adaptive? Measured, not claimed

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

## Documentation

- [docs/HEAT_EVAL.md](docs/HEAT_EVAL.md): police AI evaluation (simulated players)
- [docs/GAME_RULES.md](docs/GAME_RULES.md): formal rules of the classic duel
- [docs/PLAYTEST_GUIDE.md](docs/PLAYTEST_GUIDE.md): how to run a 15-minute playtest with a new player and what to record
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): subsystems, contracts, rendering pipeline, design decisions
- [docs/EVALUATION.md](docs/EVALUATION.md): classic adversary adaptation report
- [ASSETS_AND_AI_LOG.md](ASSETS_AND_AI_LOG.md): every asset and AI tool, with licence notes
- [docs/submission/](docs/submission/SUBMISSION.md): the hackathon submission kit (form text, cover, deck, video script). The cover and deck use real HEAT frames captured with `GPU=1 node scripts/shots.mjs heat <dev url> <dir>` (headless Chromium, needs `npm run dev`).

## What was reused

Libraries: three.js (MIT), Vite, TypeScript, Vitest and tsx. Assets: the CC0 textures and CC BY 4.0 car models listed above. The game itself was written for this hackathon.

## Tests

```bash
npm test          # 191 tests: HEAT police brain and scoring, The Mirror, The Crowd, streak and dare links, classic rules, fairness, beliefs, determinism, adaptation, ladder, daily, orders, rivalry
npm run typecheck
npx tsx scripts/heat-eval.ts   # regenerates docs/HEAT_EVAL.md
npx tsx scripts/bluff-eval.ts  # regenerates docs/bluff-eval.md
npx tsx scripts/mirror-eval.ts # The Mirror: how often a simulated player catches their twin
npx tsx scripts/crowd-eval.ts  # The Crowd: is driving like yourself really the best disguise?
npm run eval                   # regenerates docs/EVALUATION.md
```
