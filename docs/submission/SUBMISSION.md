# Submission kit: Ultimate AI Game Hackathon

Everything the submission form asks for, ready to paste. The requirements come from the event page, read on 23 Dec 2026 (see [COMPETITION_INTELLIGENCE.md](../../COMPETITION_INTELLIGENCE.md)).
**Deadline: Sunday 31 January 2027, 22:59 UTC.** You can edit the entry until then.

| # | Form field | Status | What to submit |
|---|---|---|---|
| 1 | Project title (≤ 80 chars) | ✅ ready | below |
| 2 | Summary (≤ 280 chars) | ✅ ready | below |
| 3 | Cover image | ✅ ready | [`cover.png`](cover.png) (1920×1080, a real in-game frame) |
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

## 2. Summary (255 characters)

```
Five rounds. One machine that learns how you think. Fire, bluff or back off: it seals a guess of your move before you choose, calls out your lies, leaks tells of its own and remembers you next time. Fully voiced with ElevenLabs. Plays free in the browser.
```

## 4. Technologies used

```
TypeScript (strict), three.js / WebGL2 with custom GLSL shaders, Web Audio API (all music and sound synthesised at runtime), Web Crypto (SHA-256 commit-reveal), Vite, Vitest, ElevenLabs text-to-speech (eleven_v4_turbo, voice "River", 292 pre-rendered lines), Claude Code (Claude Opus 5.5), GitHub Actions + GitHub Pages
```

## ElevenLabs question (optional)

The form's exact question was not visible when this was written. Adjust the answer to fit it.

```
ElevenLabs is the machine's voice: the only character in the game. The adversary can only say sentences from a closed, enumerable catalog that is built from what you actually did ("You said that in the third round. You lied."). That catalog is pre-rendered once: 292 lines with the premade voice River on eleven_v4_turbo, about 6,500 credits in total. So judges hear a fully voiced opponent with no API key, no per-second cost and no network dependency on ElevenLabs. A script (scripts/render-voice.ts) renders only the lines that are missing, and the key never reaches the browser. The voice carries the game: it greets returning players with their history, gloats when it guesses your move ("Three times now. I can see you.") and admits when you fool it. With the audio removed, the game falls back to subtitles.
```

## Before you press submit

- [ ] Record and upload the video (unlisted or public), then paste the YouTube link. Mention ElevenLabs in it: this counts for the ElevenLabs prize.
- [ ] Play the live link once more in a fresh browser (incognito) on the day you submit.
- [ ] Delete the ElevenLabs API key "deadhand-voice" in your ElevenLabs account. The voice is already rendered, so the key is no longer needed.
- [ ] Optional but strong for "Gameplay": have 3–5 people play it, and write down what they said and whether they pressed "Try again".
