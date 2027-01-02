# Submission kit: Ultimate AI Game Hackathon

Everything the submission form asks for, ready to paste. The requirements come from the event page, read on 23 Dec 2026 (see [COMPETITION_INTELLIGENCE.md](../../COMPETITION_INTELLIGENCE.md)).
**Deadline: Sunday 31 January 2027, 22:59 UTC.** You can edit the entry until then.

| # | Form field | Status | What to submit |
|---|---|---|---|
| 1 | Project title (≤ 80 chars) | ✅ ready | below |
| 2 | Summary (≤ 280 chars) | ✅ ready | below |
| 3 | Cover image | ✅ ready | [`cover.png`](cover.png) (1920×1080, a real HEAT frame, HUD hidden) |
| 4 | Technologies used | ✅ ready | below |
| 5 | PDF presentation (one file, ≤ 50 MB) | ✅ ready | [`DEADHAND-deck.pdf`](DEADHAND-deck.pdf) |
| 6 | YouTube link, video ≤ 5 min | ❌ **you record it** | script and shot list: [`VIDEO_SCRIPT.md`](VIDEO_SCRIPT.md) |
| 7 | Demo: playable build, free for judges | ✅ live | https://soujas447.github.io/deadhand-second-light/ |
| 8 | Public GitHub repo, README on how to run it and how AI was used | ✅ live | https://github.com/Soujas447/deadhand-second-light |
| + | ElevenLabs question (optional, for the ElevenLabs prize) | ✅ ready | below |

## 1. Title (22 characters)

```
DEADHAND: SECOND LIGHT
```

## 2. Summary

```
A police AI learns how you escape. Then it steals your car and drives like you: catch yourself. Then your past getaways all return at once, and you hide among yourselves. Your habits get you caught, then they save you. Dare a friend to hunt your twin. Voiced with ElevenLabs.
```

## 4. Technologies used

```
TypeScript (strict), three.js / WebGL2 with custom GLSL shaders (interior-mapped windows, photographic grade, bloom), glTF car models, Web Audio API (engine, sirens and radio filter synthesised at runtime), Web Crypto (SHA-256 sealed police plans), Vite, Vitest, ElevenLabs text-to-speech (eleven_v4_turbo, voice "River", 62 police-radio lines + 292 classic-duel lines, all pre-rendered), Claude Code (Claude Opus 5.5 and 5.6), Poly Haven CC0 textures, Sketchfab CC BY 4.0 car models, GitHub Actions + GitHub Pages
```

## ElevenLabs question (optional)

The form's exact question was not visible when this was written. Adjust the answer to fit it.

```
ElevenLabs is the voice of DEADHAND, the police AI you are running from. It can only say lines from a fixed list, so the whole list is pre-rendered once with the premade voice River on eleven_v4_turbo: 62 police-radio lines for HEAT (7 of them follow its mood across the night, 3 are for The Mirror, when it drives as you, and 6 for The Crowd, when it cannot tell which car is you) and 292 lines for the classic duel, about 8,000 credits in total. Judges hear it with no API key and no calls to ElevenLabs. The lines play through a radio filter in Web Audio. The voice is how the AI shows what it is thinking: it names its projection at the alarm ("My projection: the Docks. Roadblock placed."), calls out your habits ("You always run for the Docks."), calls your bluff when it thinks you are faking ("That run at the Tunnel is a fake. I have seen it before."), and breaks when you fool it ("Not the Docks... Recalculating. All units, turn around!"). A script (scripts/render-voice.ts --heat) renders only missing lines; the key never reaches the browser.
```

## Before you press submit

- [ ] Record and upload the video (unlisted or public), then paste the YouTube link. Mention ElevenLabs in it: this counts for the ElevenLabs prize.
- [ ] Play the live link once more in a fresh browser (incognito) on the day you submit.
- [ ] Delete the ElevenLabs API key "deadhand-voice" in your ElevenLabs account. The voice is already rendered, so the key is no longer needed.
- [ ] Push the latest local commits so the live site has the current HEAT build (the cover and deck were captured from the local build).
- The classic-duel cover and deck are kept as `cover-classic.png` and `DEADHAND-deck-classic.pdf`.
- [ ] Strong for "Gameplay": have 3–5 people play it, following [docs/PLAYTEST_GUIDE.md](../PLAYTEST_GUIDE.md), and put the real results in the README.
