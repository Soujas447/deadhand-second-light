# Production roadmap

Deadline: **Sun 31 Jan 2027, 22:59 UTC**. Status as of 23 Dec 2026.

## Done (verified)

- **Foundation.** Deterministic engine with the formal rules, commit-reveal seals, a 33-spec test suite.
- **Intelligence.** Structured memory, a 4-model belief system with uncertainty, an expected-utility strategy with stances and deception cost, persona evolution, grounded observations, cross-encounter memory, and an evaluation harness that shows adaptation against a baseline.
- **Visuals.** One environment: twin obsidian monolith with slit, ridged dunes, custom HDR pipeline (height fog, in-scattering, light shafts, bloom, ACES, grade, grain, letterbox) and a state-driven visual director. The five signature shots and the Second Light arc (survival dawn and catastrophe ash) were inspected in real renders on an Intel UHD iGPU.
- **Audio.** Procedural ambience, score and SFX. A hard silence gate at lock. Voice player with manifest and subtitle fallback.
- **Experience.** Title, opening, voice intro, five rounds, silence, reveal, Second Light, epilogue and end card. Refresh recovery by deterministic replay. Dev overlay. Production build runs with zero console errors.

## Next (highest impact first)

1. **Render the voice with ElevenLabs** (needs an API key: apply for the hackathon Creator code). Choose a voice and listen to all 195 lines. Retune pacing in `director.ts` against real durations. *This is the biggest remaining gap and the ElevenLabs prize criterion.*
2. **Human playtests (5–10 people).** Measure completion rate, time to first understanding, whether players notice the grounded lines, perceived trust, and replay intent. Record honestly in `docs/PLAYTESTS.md`.
3. **Hosting.** Free static HTTPS (Cloudflare Pages or GitHub Pages). Add the URL to the README. Test from a clean browser profile.
4. **Balance.** "Escalate twice, then signal" beats the adversary reliably, because early aggression raises tension until calling the bluff would trigger the Deadhand. Options: make the adversary weigh a known hawk profile from round 1; or tune tension deltas. Re-run `npm run eval` after any change.
5. **Visual polish.** Better figure silhouette (cloth flutter), wind-blown sand over dune crests, close-range monolith surface detail for the commitment push-in, catastrophe shockwave on the horizon.
6. **Accessibility.** Colour-blind check of the vermilion/amber cues (they are paired with text already), larger subtitle option, reduced-motion shake.
7. **Submission package.** 2–3 min trailer captured with OBS from the real game (Run A vs Run B with the overlay), a PDF deck, a 16:9 cover from an in-game frame, the public GitHub repo, and the ElevenLabs question in the form.

## Deliberately not built

Multiplayer, lobbies, menus, progression systems and a runtime LLM (see ARCHITECTURE.md for why).
