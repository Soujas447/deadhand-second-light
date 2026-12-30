# 100 SIMULATED game-design critiques (31 Dec 2026)

**Nothing on this page comes from a real person.** Claude wrote these critiques by taking 10 design angles and attacking HEAT from each one, the way an experienced designer would. Each critique was then checked against the code. It is a way to find design holes before human playtests, not a substitute for them ([PLAYTEST_GUIDE.md](PLAYTEST_GUIDE.md)).

Verdicts:
- **FIXED**: changed in this pass, and checked in the game or in a test.
- **IN**: already in the game (the code was checked).
- **REJECTED**: looked into and not changed, with the reason.
- **OPEN**: real, but not fixed yet, or only real players can answer it.

## The biggest findings

1. **Calling your exit was free money.** A missed call cost nothing, so the only right move was to always call. **FIXED:** leaving by another exit now costs a quarter of the bag (×0.75). A call is now a real bet: commit early for ×2, or stay flexible ([payout.ts](../src/heat/payout.ts), tested).
2. **A player who reads its odds and always takes the lowest one beats it.** This is true, and it can't be fixed by a better predictor. Any predictor whose guess is shown on screen loses to a player who picks whatever it rates lowest. We tried a sixth idea, "you do the opposite of what I expect". It moved the AI from blocking such a player 21% of the time to 22%, so it was not shipped. **REJECTED, with numbers:** [HEAT_EVAL.md](HEAT_EVAL.md) now lists those players. The real counter is already in the game: the live read sees which way you drive and sends cars, so knowing the quiet exit is not the same as reaching it.
3. **When you lose, you learn the least.** The replay of the AI's mind only showed after an escape. **FIXED:** the bust and wreck screens now show it too, with what it believed at the end ("It changed its mind 1 time. At the end it was betting 75% on the BRIDGE").

## A · Core loop and pacing

1. The time from PLAY to the first alarm must be short. **IN:** the bank is placed 40–80 m from the start, behind a 3.2 s card.
2. A chase can stall when you hide, since nothing happens. **IN:** after 8 s out of sight it drops a manhunt level and spreads units to the exits it predicts, so the hunt changes shape.
3. Five banks per night may be too long for a judge. **OPEN:** only real players can tell us. Each bank is a full loop, so stopping early still shows everything.
4. A bust ends a bank, but you lose nothing big. **IN:** you lose the bag and a quarter of your cash, and you only get one bail-out a night.
5. Restarting after a lost night should take one key. **IN:** Enter, labelled PROVE IT WRONG.
6. Between banks the result screen is long. **IN:** the button comes right after the score, and the crew cards are hired with 1–3.
7. The drive to the bank has no tension. **REJECTED:** it is a 5-second breath before the chase, and the police file box shows what it believes about you while you drive.
8. Escalation within a chase must be felt. **IN:** a manhunt level every 20 s while seen, plus one more car each time, and the helicopter from level II.
9. Escalation across the night must be felt. **IN:** a bigger vault each bank, 2 roadblocks from bank 3, and a voice that follows its score ("last bank").
10. The last bank had no special twist. **FIXED:** the last vault is a double vault, twice the cash at stake, and the card and the slam say so.

## B · Decisions and depth

11. The bet had no cost, so it was not a decision. **FIXED** (see the biggest findings).
12. Is there a real reason to stay in the chase longer? **IN:** the bag grows only while they can see you, so staying seen is greed and hiding is safe but cold.
13. The player couldn't tell the bag had stopped growing while hidden. **FIXED:** the HUD now reads "HIDDEN: NOT GROWING".
14. Faking needs feedback the instant it works. **IN:** THEY BIT, slow motion, a shake and a nitro refill.
15. A habitual faker should be countered. **IN:** it learns your fake rate and calls your bluff, and a double bluff beats that.
16. GHOST once per bank might be the only answer to a box-in. **IN** as intended: reversing out and the shockwave also work, and the bust tip names all three.
17. The crew choice should change how you play, not just add numbers. **IN** in part: some crew members work on the AI (marked WORKS ON THE AI), e.g. one leaks where the roadblocks are.
18. Roadblocks are always at the same four gates. **REJECTED:** four fixed exits are what make its predictions readable. The bank moves, and so does which exit is nearest.
19. Taking the AI's lowest exit is a dominant plan. **REJECTED** (see the biggest findings).
20. The call window could be missed by a new player. **IN:** 9 s for a new driver, a pause doesn't use it up, and a gold line now drains under it (**FIXED**).

## C · The AI as an opponent

21. It must visibly adapt, not just claim to. **IN:** IT LEARNED · THE BRIDGE 7% → 34% from bank 2, the rivalry chart across nights, and a sealed plan with a hash checked on escape.
22. Its mind should be visible in the world, not only in panels. **FIXED:** out of sight, the helicopter beam hunts up the road toward the exit it now believes in.
23. It needs a personality, not a status readout. **IN:** 53 voiced lines that follow the night (smug, rattled, a last-bank warning).
24. It should taunt you with a habit it really has. **IN:** the taunt names the idea it trusts most, the same one shown in the file box.
25. It should never cheat. **IN:** the live read sees only what a unit or the helicopter can see. Out of sight, it works from your last known move.
26. It should admit when it is guessing. **IN:** IT IS WATCHING / IT WAS GUESSING below 40% sure.
27. It should model a player who models it. **REJECTED** (finding 2, with numbers).
28. After a loss you should see what it was thinking. **FIXED** (finding 3).
29. Returning players should meet the rival at once. **FIXED:** the title screen now shows tonight's bet ("TONIGHT IT WILL BET ON FAVOURITE EXIT · 62% OF ITS WEIGHT").
30. Daily heist: everyone should face the same AI. **IN:** the same seed and an empty file for everyone that day.

## D · Risk and reward

31. Missed bets: **FIXED** (×0.75).
32. Do the bonuses stack in a way players can see? **IN:** each one is listed on the result screen, and the big number includes order bonuses.
33. The ×1.5 surprise should need a real file. **IN:** only after 2 escapes in its file.
34. A bail-out fee of 25% of your cash can feel cruel late in a night. **OPEN:** it makes the second chance matter. Real players will tell us whether it stings too much.
35. Near misses must pay, or players won't take risks. **IN:** NEAR MISS +250 and nitro for police cars, CLOSE CALL for traffic.
36. Wrecking police cars could be too strong. **IN** as tuned: it costs you car health, and the wrecked car respawns after 9 s.
37. Damage carries over between banks. **IN:** the garage repairs part of it, and a warning shows under 60%.
38. Roadblocks should hurt but not end a run. **IN:** 28% of your car per roadblock smashed.
39. A clean-night bonus rewards care. **IN:** +$25,000 for all 5 banks without being caught.
40. Orders give side goals. **IN:** 3 a night, with the bluff orders only once its file shows you faking.

## E · Difficulty and fairness

41. A new player may be caught too often. **OPEN:** the game's own test autopilot gets caught a lot, but it is a poor driver. Only real players can answer this.
42. Police must never be faster than you nearby. **IN:** near you their top speed is below yours, so a straight can always be won.
43. A PIT spin followed by an instant bust feels unfair. **IN:** 2.5 s of grace after a PIT.
44. The bust rule must be readable. **IN:** a bar, plus KEEP MOVING · CAUGHT IN 1.2 in the middle of the screen.
45. The bust tip should say what really happened. **IN:** pit, wall, boxed or stopped, worked out from what led to the bust.
46. Spawns must not appear on top of you. **IN:** cars spawn 110–230 m away.
47. Banks too close to an exit gave free getaways. **IN** (fixed in the first pass): at least 115 m from every exit.
48. Is there an accessibility difficulty? **IN:** game speed, calmer motion, text size and volume.
49. The helicopter could make hiding impossible. **IN:** it only joins from manhunt level II, and its beam has to find you.
50. Police may pile up in a jam. **OPEN:** not measured. Cars do collide with each other and reverse when stuck.

## F · Feedback and game feel

51. Sparks looked like round red blobs floating over the road. **FIXED:** they are now short streaks that skip off the wet road, and drift sparks are gold.
52. Speed must feel fast. **IN:** the field of view widens with speed (more with nitro), plus shake, streaks and rain.
53. Hits need weight. **IN:** dents on both cars, a clang, shake and sparks.
54. Wrecking a police car needs a moment. **IN:** COP DOWN, slow motion, a boom and the front folding in.
55. The vault opening should feel like a bang. **IN:** a flash, a spark burst, slow motion and VAULT CRACKED.
56. Smoke from a damaged car covered the car itself. **IN** (fixed last pass): smoke fades near the camera.
57. Sound should tell you about danger. **IN:** a danger layer under 35% car or while the bust bar fills, plus helicopter rotors.
58. Big text messages can stack on top of each other. **IN:** one slam at a time, with the AI's call held for 3 s.
59. The escape needs a payoff. **IN:** slow motion, a letterbox, a slam, then the result with the replay.
60. Stunts should chain. **IN:** a chain multiplier with a 4 s timer bar.

## G · Readability and onboarding

61. The title screen asks you to read a lot. **OPEN:** three short rule cards and one line on the bet. A judge may still skip it. The first bank teaches by arrow.
62. Where are the exits? **IN:** labelled on the minimap, and lit beams in the world.
63. Which exit does it fear? **IN:** a live guess panel, plus a red mark on the minimap when one exit clearly leads.
64. Where are the roadblocks? **IN:** spotted when you get close (or leaked by a crew member), and tagged on the result screen.
65. The bet's risk must be written where you bet. **FIXED:** "LEAVE BY ANOTHER EXIT AND YOU LOSE A QUARTER OF THE BAG" under the call box, and "ELSEWHERE ×0.75" once you've called.
66. Panels can cover the road. **IN:** one right-hand panel at a time, and a compact HUD on phones.
67. Small text was hard to read. **IN** (fixed in the first pass): a readable minimum size.
68. Screen readers should hear the key moments. **IN:** the alarm, the AI's call, the bust warning and orders are announced.
69. Colour alone should not carry meaning. **OPEN:** exits also have names everywhere, but the replay route is colour-coded only.
70. Controls must be shown. **IN:** on the title screen, rebindable in settings, with touch labels on phones.

## H · Progression and "one more run"

71. What brings a player back tomorrow? **IN:** the daily heist (the same city for everyone) and the police file that persists.
72. A rival that remembers you is the hook. **IN:** YOU VS THE MACHINE, its hit rate night by night, and what it will bet on next.
73. The hook should be visible before you press PLAY. **FIXED** (critique 29).
74. Best scores. **IN:** the top 5 kept on this device, and a daily best.
75. Sharing a result. **IN:** a Copy result button with the AI's record against you.
76. There are no unlocks (cars, cities). **REJECTED for now:** the AI's file is the progression. More unlocks would dilute it before the deadline.
77. The leaderboard is only local. **OPEN:** an online board needs a server, and this is a static site.
78. Crew picks only last one night. **IN** by design: each night starts fresh, while the AI's file does not.
79. A new best should feel big. **IN:** NEW BEST, a sound, and the number counting up.
80. Losing should still teach. **FIXED** (finding 3).

## I · World, characters and fantasy

81. Buildings are plain boxes up close. **OPEN:** light, rain, neon and signs carry the look, but the models are simple. This is the biggest graphics gap.
82. Traffic should react to the chase. **IN:** traffic cars get knocked loose and dented.
83. Police should look like they think. **IN:** roles such as chase and PIT, searchers that go to predicted exits, and cars that turn back when you are seen again.
84. Banks should differ. **IN:** 5 named banks with their own sign, in 30 spots.
85. The city should feel alive at night. **IN:** lit windows, shop signs, street-lamp light shafts and wet roads.
86. The helicopter should be a character. **IN:** nav lights, a beam and rotor sound. Now **FIXED** to hunt where the AI points.
87. The fantasy is "out-think a machine". **IN:** every system feeds it: the sealed plan, the live guess, fakes, the replay.
88. The story frame is thin. **REJECTED:** "A DEADHAND STORY" and the police voice are enough for a 10-minute game.
89. No real brands or copied assets. **IN:** CC BY cars, credited, and invented banks and shops.
90. The look should match its film-still reference. **IN** in part (the last pass): light shafts, haze and grain. Close-up buildings are still the weak spot (81).

## J · Controls, platforms and polish

91. Handling must feel "just right". **OPEN:** this is a side-quest criterion, and it needs real hands. Drift and nitro are in.
92. A drift should be worth doing. **IN:** nitro while drifting, and a DRIFT stunt with cash.
93. Getting stuck on walls. **IN:** R resets the car, and the bust tip teaches braking into turns.
94. Controllers. **IN:** stick, triggers, buttons and the D-pad to call.
95. Phones. **IN:** analog steering and a landscape HUD. Not yet tried on a real phone (**OPEN**).
96. Pause must stop everything. **IN:** all game timers run on game time.
97. Frame rate. **IN:** about 34 fps headless on this machine at 1920×1080, with an automatic quality ladder.
98. Errors must not freeze the game. **IN:** the loop keeps running past an error in one frame.
99. Two screens acting on one key press. **IN** (fixed in an earlier pass): one owner for screen keys.
100. Loading time. **OPEN:** not measured on a slow connection.

## What changed in code this pass

- [payout.ts](../src/heat/payout.ts): `MISS_X = 0.75`, and `missed` in the result. The test covers it.
- [heat.ts](../src/heat/heat.ts):
  - BET LOST on the result screen
  - the risk written in the call box
  - "HIDDEN: NOT GROWING" on the bag
  - tonight's bet on the title screen
  - the replay on bust and wreck screens
  - the searchlight hunting toward its top exit
  - a draining call timer
- [replay.ts](../src/heat/replay.ts): `caughtLine`, tested.
- [scene.ts](../src/heat/scene.ts): spark streaks that bounce.
- [heat-eval.ts](../scripts/heat-eval.ts): two "reads its odds, takes the lowest" players, so the limit in finding 2 is measured, not hidden.
