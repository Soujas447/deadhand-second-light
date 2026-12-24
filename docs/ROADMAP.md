# Production roadmap

Deadline: **Sun 31 Jan 2027, 22:59 UTC**. Status as of 23 Dec 2026.

## Done (verified)

- **Foundation.** Deterministic engine with the formal rules, commit-reveal seals, a 39-spec test suite.
- **Intelligence.** Structured memory, a 5-model belief system with uncertainty, an expected-utility strategy with stances and deception cost, persona evolution, grounded observations, cross-encounter memory, and an evaluation harness that shows adaptation against a baseline.
- **Visuals.** One environment: twin obsidian monolith with slit, ridged dunes, custom HDR pipeline (height fog, in-scattering, light shafts, bloom, ACES, grade, grain, letterbox) and a state-driven visual director. The five signature shots and the Second Light arc (survival dawn and catastrophe ash) were inspected in real renders on an Intel UHD iGPU.
- **Audio.** Procedural ambience, score and SFX. A hard silence gate at lock. Voice player with manifest and subtitle fallback.
- **Two-way bluffing (23 Dec).** The player speaks before every seal; a fifth belief model ("do they do what they say?") starts from naive trust and must earn its suspicion out-of-sample. Grounded accusations and a player trust ledger. Declarations survive refresh without allowing a re-roll.
- **Physical consequences (23 Dec).** Escalations erupt as vermilion pillars on each side's horizon and keep burning; signals flare and die (snuffed when exposed). Fixed a pipeline bug that drew the sky over any depth-less light.
- **Tells, nights, share card (23 Dec).** One hidden leak per encounter (slit flicker or pause), feints once the player catches it twice, a confession in the epilogue; night counter; spoiler-free share text.
- **The replay loop (23 Dec).** A sealed guess of the player's move every round (IT READ YOU / YOU FOOLED IT, verified), a DEFCON 5→1 ladder where higher ranks leak fewer tells, win and day streaks, a "so close" counterfactual on the end screen, Enter to replay, replays skip the title, and the ending can be skipped. 9 new tests.
- **It talks back about its guesses, and the daily machine (23 Dec).** Spoken reactions after every round (16 new voiced lines), a sting and slit flare on a read, a read ledger in the epilogue. A shared daily machine (fixed seed, no player memory, one try, its own streak and greeting); 2 more voiced lines. 292 lines in total.
- **Cities (23 Dec).** The score is shown as 10 cities per side, lit on each side's horizon. They stutter and go dark as the other side scores (staggered, with a crack in the audio), and both skylines black out in a catastrophe. HUD city pips; every rules text is in cities. Exhaustive test: max score 9 < 10, and cities give the same winner as points.
- **Plain words (23 Dec).** How-to-play card on the first encounter, always-visible move helpers, POINTS/DANGER labels, plain verdicts.
- **Teaching (23 Dec).** Engine-computed payoff preview on hover; plain-language reveal explanations.
- **Experience.** Title, opening, voice intro, five rounds, silence, reveal, Second Light, epilogue and end card. Refresh recovery by deterministic replay. Dev overlay. Production build runs with zero console errors.

## Next (highest impact first)

1. ~~**Render the voice with ElevenLabs**~~ **Done 23 Dec** (292 lines, River, eleven_v4_turbo). Remaining: retune pacing against real line lengths, and delete the API key `deadhand-voice` in ElevenLabs once no more lines are needed.
   Original note: **Render the voice with ElevenLabs** (needs an API key: apply for the hackathon Creator code). Choose a voice and listen to all 264 lines. Retune pacing in `director.ts` against real durations. *This is the biggest remaining gap and the ElevenLabs prize criterion.*
2. **Human playtests (5–10 people).** Measure completion rate, time to first understanding, whether players notice the grounded lines, perceived trust, and replay intent. Record honestly in `docs/PLAYTESTS.md`.
3. **Hosting.** Free static HTTPS (Cloudflare Pages or GitHub Pages). Add the URL to the README. Test from a clean browser profile.
4. **Balance.** Two exploits fixed 23 Dec (see GAME_RULES.md › Balance history): no fixed scripted strategy now beats the adversary on average. The 24 Dec simulated playtest found a third (save both missiles for the end), fixed by timing memory and the Deadhand; the learning adversary now beats the baseline against all 14 scripted players. **Known costs:** more matches end the world against random play (20% vs 10%); "do the opposite of its last move" still climbs too fast (simulated ladder: breaks the Deadhand in 63% of 10-match runs), and passive first-timers (always back off) still lose nearly every match. **Still missing:** human playtests.
5. **Visual polish.** Better figure silhouette (cloth flutter), wind-blown sand over dune crests, close-range monolith surface detail for the commitment push-in, catastrophe shockwave on the horizon.
6. **Accessibility.** Colour-blind check of the vermilion/amber cues (they are paired with text already), larger subtitle option, reduced-motion shake.
7. **Submission package.** 2–3 min trailer captured with OBS from the real game (Run A vs Run B with the overlay), a PDF deck, a 16:9 cover from an in-game frame, the public GitHub repo, and the ElevenLabs question in the form.

## Deliberately not built

Multiplayer, lobbies, menus, unlock/shop progression and a runtime LLM (the only progression is the DEFCON ladder) (see ARCHITECTURE.md for why).
