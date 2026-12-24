# Video: script and shot list (target 3:15, limit 5:00)

The judges score four things: **Gameplay, Use of AI, Technical execution, Architecture and code**. The ElevenLabs prize wants ElevenLabs mentioned in the video. The video hits each one, in that order, using only real footage from the game.

## How to record (free)

1. Install **OBS Studio**. Add a *Window Capture* of Chrome, plus *Desktop Audio* so the machine's voice is recorded. Set Output to 1920×1080, 60 fps, MP4.
2. Open the live game in a fresh window: https://soujas447.github.io/deadhand-second-light/. Make the window as big as your screen allows and press F11 for full screen.
3. Record several matches and cut the best moments together. Any free editor works (CapCut, DaVinci Resolve, Clipchamp, which comes with Windows).
4. Record the voice-over separately with your own voice, or put the lines below on screen as captions. Both work. Do **not** make it look as if the game's voice says the voice-over lines.
5. Upload to YouTube as *Unlisted* or *Public*. Paste the link in the form.

Useful keys while recording: **`** opens the AI overlay, **M** mutes, hold **Space** to skip the intro, **F** opens the files, **D** starts today's machine. `?dev` in the URL opens the overlay from the start.

## Shot list

| Time | On screen (real footage) | Voice-over / caption |
|---|---|---|
| 0:00–0:12 | Black. The establishing shot fades in: the monolith in the desert. The machine speaks its first lines. | *(no voice-over; let the game's voice play)* |
| 0:12–0:35 | The How-to-play card, then the three move buttons with their plain words. | "Deadhand is a three-minute standoff against a machine that learns how you think. Five rounds. Each round you both choose in secret: fire for real, bluff, or back off. Both fire, and everyone loses." |
| 0:35–1:10 | One full round: you speak first ("I will stand down"), it answers, the *IT HAS GUESSED YOUR MOVE · sealed* line, you hold to lock, silence, the reveal, then **IT READ YOU** or **YOU FOOLED IT**, and a city going dark on the horizon. | "Before you choose, it seals a guess of your move, with a SHA-256 hash you can check. At the reveal it opens the guess. Being hard to read is the skill." |
| 1:10–1:50 | Press **`**: the overlay with live beliefs, confidence, stance and reasons. Then show the table from `docs/EVALUATION.md`, or the deck's evaluation slide. | "This is the AI's real state: a Bayesian model of you, with its uncertainty. We measured it. Against 13 of 14 scripted players, the learning machine beats the same machine with no memory. Against a random player, where there is nothing to learn, the edge almost disappears, as it should." |
| 1:50–2:15 | A round where it calls out your history ("You said that in the third round. You lied."), with the subtitle visible. | "Every line it speaks comes from what you actually did. It can only say sentences from a fixed catalog, so we rendered the whole catalog once with ElevenLabs: 292 lines, no key in the browser, nothing to pay while judges play." |
| 2:15–2:45 | An order ticking off on the left, then the end screen: the files typing out, *So close* with the move that would have won, the DEFCON ladder, and **Try again**. Then the title screen with today's machine and the orders. | "Why one more run? Three orders to chase, a secret file for each one, a ladder from DEFCON 5 to breaking the Deadhand, one shared daily machine, and it tells you the exact move that would have won." |
| 2:45–3:05 | A fast montage: code in the editor (`src/engine`, `src/ai`), the tests passing (`npm test`, 60 tests), the procedural world. | "The engine is deterministic and authoritative. The AI makes its decisions locally, with no live model. Every texture, sound and note of music is generated in code. 60 tests, plus a simulation harness that plays 500 matches per player type." |
| 3:05–3:15 | The ending light. A card with the title and the link. | "Deadhand: Second Light. Free in your browser. Built with Claude Code and ElevenLabs." |

## Honesty rules for the video

- Show only real gameplay; do not stage outcomes in an editor.
- Say "measured against scripted bots" for the evaluation numbers, not "against players". No human playtest numbers exist yet.
- Do not say a live AI model is talking. The voice is pre-rendered ElevenLabs audio, and the decisions come from a local probabilistic model.
