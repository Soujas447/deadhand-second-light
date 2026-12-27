# Video: script and shot list (target 3:20, limit 5:00)

The judges score four things: **Gameplay, Use of AI, Technical execution, Architecture and code**. The ElevenLabs prize wants ElevenLabs mentioned in the video. The video hits each one, in that order, using only real footage from the game.

## How to record (free)

1. Install **OBS Studio**. Add a *Window Capture* of Chrome, plus *Desktop Audio* so the machine's voice is recorded. Set Output to 1920×1080, 60 fps, MP4.
2. Open the live game in a fresh window: https://soujas447.github.io/deadhand-second-light/. Make the window as big as your screen allows and press F11 for full screen.
3. Record several matches and cut the best moments together. Any free editor works (CapCut, DaVinci Resolve, Clipchamp, which comes with Windows).
4. Record the voice-over separately with your own voice, or put the lines below on screen as captions. Both work. Do **not** make it look as if the game's voice says the voice-over lines.
5. Upload to YouTube as *Unlisted* or *Public*. Paste the link in the form.

Useful keys while recording (HEAT): **Enter** starts a night, **D** the daily heist, **1–4** calls your shot, **E** GHOST, **Shift** shockwave, **M** mutes. Play a few nights before recording, always using the same exit, so the police AI has a habit to call out on camera.

## Shot list

| Time | On screen (real footage) | Voice-over / caption |
|---|---|---|
| 0:00–0:12 | The city at night, the crimson car rolling up to a bank. The alarm. The radio: *"Alarm. My projection: the Docks. Roadblock placed."* | *(no voice-over; let the game's radio play)* |
| 0:12–0:35 | The title screen rules (rob, escape, trick the police, call your shot, get greedy), then the first chase starting. | "Deadhand: Heat. Rob five banks in one night. After every job a police AI predicts which of four exits you will use and blocks it. It learns only from how you really drive." |
| 0:35–1:05 | The CALL YOUR SHOT box: press a number. The chase, the heat stars climbing, the hot bag growing. An escape with **CALLED IT ×2**. | "Bet on your exit in the first seconds and the cash doubles. The longer you stay, the bigger the bag and the more police. Escape to keep it. Get caught and it is gone." |
| 1:05–1:35 | A fake-out: drive at one exit, **THEY BIT** in slow motion, the radio *"Not the Docks... Recalculating."*, then escape another way. **OUTSMARTED**. | "Its plan is sealed with SHA-256 before you move, and checked when you escape. Make it commit, then switch." |
| 1:35–2:10 | A new night: the radio says *"You always run for the Docks."* and the roadblock is waiting there. Then the table from `docs/HEAT_EVAL.md`. | "Be predictable and it catches on. Measured against simulated players: it blocks a player with a favourite exit 61% of the time, against 25% for random roadblocks. Against a random player it does no better than chance, because there is nothing to learn." |
| 2:10–2:35 | A few radio lines in a row, with the radio text box visible. | "Every line the police AI can say comes from a fixed list, so we rendered all of it once with ElevenLabs and run it through a radio filter. No key in the browser, nothing to pay while judges play." |
| 2:35–2:55 | Close shots: the hero car, a police cruiser with its lightbar, lit rooms behind office windows, the street at night. | "The city is built in code, with interior-mapped windows and a photographic grade. Textures from Poly Haven, car models from Sketchfab creators under CC BY, credited in the game." |
| 2:55–3:10 | Code in the editor (`src/heat/brain.ts`), `npm test` passing (93 tests). | "Built with Claude Code. The police brain is a small probabilistic model, not a live language model. 93 tests, plus a simulation harness." |
| 3:10–3:20 | A CLEAN NIGHT screen if you get one, else the escape panel. A card with the title and link. | "Deadhand: Heat. Free in your browser. Built with Claude Code and ElevenLabs." |

## Honesty rules for the video

- Show only real gameplay; do not stage outcomes in an editor.
- Say "measured against simulated players" for the evaluation numbers, not "against players". No human playtest numbers exist yet.
- Show the car-model credits (title screen) at least once.
- Do not say a live AI model is talking. The voice is pre-rendered ElevenLabs audio, and the decisions come from a local probabilistic model.
