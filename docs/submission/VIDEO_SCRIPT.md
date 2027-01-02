# Video: script and shot list (target 3:50, limit 5:00)

The judges score four things: **Gameplay, Use of AI, Technical execution, Architecture and code**. The ElevenLabs prize wants ElevenLabs mentioned in the video. The video hits each one, in that order, using only real footage from the game.

## How to record (free)

1. Install **OBS Studio**. Add a *Window Capture* of Chrome, plus *Desktop Audio* so the machine's voice is recorded. Set Output to 1920×1080, 60 fps, MP4.
2. Open the live game in a fresh window: https://soujas447.github.io/deadhand-second-light/. Make the window as big as your screen allows and press F11 for full screen.
3. Record several matches and cut the best moments together. Any free editor works (CapCut, DaVinci Resolve, Clipchamp, which comes with Windows).
4. Record the voice-over separately with your own voice, or put the lines below on screen as captions. Both work. Do **not** make it look as if the game's voice says the voice-over lines.
5. Upload to YouTube as *Unlisted* or *Public*. Paste the link in the form.

Useful keys while recording (HEAT): **Enter** starts a night, **D** the daily heist, **1–4** calls your shot, **E** GHOST, **Shift** shockwave, **M** mutes. Play a few nights before recording, always using the same exit, so the police AI has a habit to call out on camera. For the bluff shot, play a few nights where you drive at one exit and switch to the opposite one at the last moment; after 3–4 of those it starts calling your bluff.

## Shot list

| Time | On screen (real footage) | Voice-over / caption |
|---|---|---|
| 0:00–0:30 | **Open with THE MIRROR.** The question screen with your own car: *IT TOOK YOUR CAR. IT DRIVES LIKE YOU. WHERE WOULD YOU RUN?* Place the roadblock, chase, then the twin hitting it or getting away. Show the result screen. | "This police AI learned how I escape. So it stole my car, and now it drives like me. I get one roadblock. To catch it, I have to predict myself. If I do, it loses that habit for good. If I don't, it knows me better than I do." |
| +0:25, right after it | **THE CROWD** (press **H** on the title after three recorded getaways). *ONE OF THESE IS YOU*, several identical cars leaving together, the panel *WHICH ONE IS REAL?*, then **THE LIGHT IS COMING** and *HOLD YOUR LINE* with the beam on two identical cars, and if you can get it, **THEY ARRESTED THE WRONG YOU**. | "Then my past getaways come back, all at once, in my car. The police know one of us is real, but not which. My habits got me caught. Now they are my disguise. But a recording can't react. So when the light is on me, I can't flinch." |
| +0:55 from here | The city at night, the crimson car rolling up to a bank. The alarm. The radio: *"Alarm. My projection: the Docks. Roadblock placed."* | *(no voice-over; let the game's radio play)* |
| 0:12–0:35 | The police file panel before a bank (IT TRUSTS · FOR THIS BANK IT LEANS · YOUR BLUFF RATE), then the chase starting. | "Deadhand: Heat. Rob five banks in one night. A police AI keeps a file on how you escape, and before every bank it shows you what it thinks it knows." |
| 0:35–1:00 | CALL YOUR SHOT: press a number. The live prediction panel moving as you drive. A fake-out: **THEY BIT** in slow motion, *"Not the Docks... Recalculating."*, escape another way. | "Its roadblock plan is sealed with SHA-256 before you move. During the chase it reads your heading live. Make it commit, then switch." |
| 1:00–1:30 | After a few nights of faking: **IT CALLS YOUR BLUFF**, the radio *"That run at the Bridge is a fake. I have seen it before."*, its car waiting where you double back. Then a double bluff: go straight and escape. | "Fake too often and it learns that too. It calls your bluff and waits where you usually double back. So you go straight, and that is a bluff as well." |
| 1:30–1:50 | The escape screen with three crew cards; hire one (key 1–3). The crew line in the HUD. | "After each bank you hire one specialist for the night. Most of them work on the AI: blind its live read, leak its roadblocks, wipe its bluff file." |
| 1:50–2:15 | The end-of-night report: what it said, what you did, bank by bank. Then the tables from `docs/HEAT_EVAL.md` and `docs/bluff-eval.md`. | "Measured against simulated players: it blocks a player with a favourite exit 61% of the time, against 25% for random roadblocks, and it catches drivers who always fake to the opposite exit 55% of the time instead of 30%. Against random players it does no better than chance, because there is nothing to learn." |
| 2:10–2:15 | The streak screen (**C** on the title): *NOW IT READS YOUR ROADBLOCKS TOO*. Then **F**, the link, and a friend's screen: *HOW WELL DO YOU KNOW THEM?* | "How many of you can you catch in a row? And do your friends know you well enough to catch you?" |
| 2:15–2:35 | A few radio lines in a row, with the radio text box visible. | "Every line it can say comes from a fixed list, so all 62 were rendered once with ElevenLabs and run through a radio filter. No key in the browser, nothing to pay while judges play." |
| 2:35–2:55 | Close shots: the hero car, a police cruiser with its lightbar, lit rooms behind office windows, crash damage. Quickly: the settings menu (high contrast, sound guide) and touch controls on a phone if you have one. | "The city is built in code. It plays on keyboard, controller or touch, with high contrast, a sound guide, remappable keys and screen-reader support." |
| 2:55–3:10 | Code in the editor (`src/heat/mind.ts`), `npm test` passing (191 tests). | "Built with Claude Code. The police mind is small, pure and tested headless, not a live language model." |
| 3:10–3:20 | A CLEAN NIGHT screen if you get one, else the escape panel. A card with the title and link. | "Deadhand: Heat. Free in your browser. Built with Claude Code and ElevenLabs." |

## Honesty rules for the video

- Show only real gameplay; do not stage outcomes in an editor.
- Do not say "first ever". Games have let you fight a copy of yourself before. What we have not found elsewhere is beating the copy by predicting yourself, and deleting the habit when you win.
- If you test on a phone, say so; touch has only been tested with simulated touches so far.
- Say "measured against simulated players" for the evaluation numbers, not "against players". No human playtest numbers exist yet.
- Show the car-model credits (title screen) at least once.
- Do not say a live AI model is talking. The voice is pre-rendered ElevenLabs audio, and the decisions come from a local probabilistic model.
