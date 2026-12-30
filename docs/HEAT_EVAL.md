# HEAT: does the police brain learn? (SIMULATED players)

These are **simulated players, not humans**. Each one does 12 getaways, 400 times over.
Before each getaway the police put up **one** roadblock (the real game uses 1 at jobs 1–2, 2 from job 3).
"Blocked" means the exit the player chose had the roadblock on it.

| Simulated player | Random police | Learning police | Lift |
|---|---|---|---|
| Favourite exit (Docks 80%) | 25% | **60%** | 2.4× |
| Always the nearest exit | 25% | **77%** | 3.1× |
| Nearest or 2nd nearest | 25% | **37%** | 1.5× |
| Same as last time (75%) | 25% | **59%** | 2.4× |
| Rotates Bridge→Tunnel→Docks→Highway | 25% | **48%** | 1.9× |
| Avoids last exit, else random | 26% | **26%** | 1.0× |
| Reads its odds, takes the lowest | 26% | **21%** | 0.8× |
| Takes the lowest 70%, else random | 25% | **20%** | 0.8× |
| Random (control) | 26% | **25%** | 1.0× |

How to read it: random roadblocks hit any player 25% of the time. The learning
police hit habitual players far more often, and stay near chance against the
random control, so it is reading habits, not cheating. Exits used: BRIDGE, TUNNEL, DOCKS, HIGHWAY.

Regenerate: `npx tsx scripts/heat-eval.ts`
