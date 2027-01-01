# 50 SIMULATED deployment critiques (2 Jan 2027)

**Nothing on this page comes from a real person.** Claude wrote these critiques as if a deployment engineer, a judge on a slow laptop and a player on a phone were reviewing the live site, then checked each one against the live site or the code. There is one rule: **no fix may change the gameplay or the look.**

Live site: https://soujas447.github.io/deadhand-second-light/

Verdicts:
- **FIXED**: changed in this pass.
- **IN**: already true, checked on the live site.
- **REJECTED**: looked into and not changed, with the reason.
- **OPEN**: real, but needs you or other accounts.

## Getting to the game

1. The first screen was black for 8–10 s while files loaded. A judge could think it was broken. **FIXED:** a loading screen is written into the page itself, so it shows before any script runs. Its progress bar counts real files ("Loading the city · 99 of 118").
2. The loading screen must not hide a ready game. **IN:** it fades when the title is up *and* every file has loaded. Measured live: all files done at 6.8 s, title and fade at 8.1 s.
3. The loading screen must not hang the other modes. **IN:** the lane arcade and classic duel hide it at once. Checked live: no errors, 36 and 45 fps.
4. If the script never runs (an old browser, a blocked script), the page would say "Loading" forever. **FIXED:** after 45 s it says so plainly and names the browsers that work.
5. No WebGL2 on this device. **IN:** a plain message names the browsers that work.
6. The graphics context is lost mid-game (GPU reset). **IN:** the page reloads itself.
7. JavaScript is turned off. **IN:** a `noscript` message.
8. A mistyped link showed GitHub's generic 404 page. **FIXED:** a dark HEAT page ("WRONG TURN") sends you back to the game after 4 s, with a PLAY button.
9. http:// links. **IN:** GitHub sends them on to https (301), and browsers remember to use https (HSTS).
10. The play link was on line 49 of the README. **FIXED:** a big PLAY IT NOW link and the preview card sit right under the title.

## Download and speed

11. Total first load is about 16.5 MB. **REJECTED for now:** every way to shrink it was measured, and each one changes the look (see 12–14). The loading screen now covers the wait.
12. The models are big. **IN:** they are already compressed (packed meshes, WebP textures).
13. Re-saving the road and wall textures as lossy WebP would save 2.5 MB. **REJECTED:** measured with ffmpeg, the bump detail scored only 0.80 and 0.86 on a 0-to-1 similarity scale. The wet road would look different.
14. Lossless WebP for the same textures. **REJECTED:** the files grow from 5.4 MB to 9.1 MB.
15. The game script is 1.09 MB. **IN:** served gzipped at 314 KB.
16. The voice must not slow the first screen. **IN:** its 54 files (2.9 MB) load after you press PLAY, in the background.
17. Browsers must never run a stale script after an update. **IN:** script and style names carry a content hash, so every build gets new file names.
18. The page itself is cached for 10 minutes by GitHub. **REJECTED:** GitHub Pages sets that, and it cannot be changed. The post-deploy check (31) busts the cache, so it always tests the new build.
19. No source maps are shipped. **IN:** they are smaller and don't expose the code.
20. Frame rate on arrival. **IN:** 29–35 fps in headless tests of the live site on this machine, with an automatic quality ladder for weak GPUs.

## Sharing the link

21. Pasting the link into Discord, Slack or the submission form showed no preview. **FIXED:** a 1200×630 card (police chase, HEAT, "Make it wrong.") with the matching tags.
22. The page description described the old classic mode. **FIXED:** it now describes HEAT.
23. No tab icon. **FIXED:** a red H icon, built into the page.
24. Browser bar colour on phones. **FIXED:** a dark theme colour.
25. The preview image must be reachable. **IN:** checked live (200), and checked again by the pipeline on every deploy.
26. Deep links to the other modes. **IN:** `?lanes` and `?classic` both work live.
27. The daily heist has the same number for everyone. **IN:** it is worked out from the date, so everyone on the same day gets the same city and police plan.
28. A judge should know which build they played. **FIXED:** the build (commit and time) is in the browser console and on `<html data-build>`. Nothing shows on screen.
29. Title length in the browser tab. **IN:** short and readable.
30. A README image that links to the game. **FIXED** (10).

## The pipeline

31. Nothing checked the live site after a deploy. A green run could still mean a broken site. **FIXED:** a `verify` job loads the live site after every deploy, with a cache-busting link, and checks:
    - it serves **this commit's** build (the commit id is inside the script)
    - the preview card and a car model load
    - the 404 page answers

    If the live site doesn't serve the new build within 3 minutes, the run turns red.
32. Tests must gate the deploy. **IN:** `npm test` runs before the build, and a failing test stops the deploy.
33. Type errors must gate the deploy. **IN:** `npm run build` runs the type checker first.
34. Two pushes in a row must not race. **IN:** the pipeline runs one deploy at a time, and a new push cancels the one still in progress.
35. The build must be repeatable. **IN:** `npm ci` from the lock file, with Node pinned to 22.
36. No secrets in the build. **IN:** the voice is pre-rendered. Every push is checked for key-shaped strings, and the ElevenLabs key lives only in a local, ignored file.
37. Least permissions. **IN:** the pipeline can read the repo and write Pages, nothing else.
38. Rolling back a bad build. **IN:** revert the commit and push. The pipeline redeploys the previous version in about 2 minutes.
39. The deploy history can be seen. **IN:** every run is listed on the repo's Actions tab, with its live link.
40. Someone could deploy by hand by mistake. **IN:** a deploy only happens from `main` or a deliberate manual run.

## Reliability and reach

41. The only host is GitHub Pages. If it is down during judging, there is no game. **OPEN:** uploading the `dist/` folder to itch.io as an HTML5 game (free) gives a mirror. It needs your itch.io account.
42. Fonts come from Google. If that is blocked (some school or company networks), the fonts fall back. **OPEN:** self-hosting the two fonts would remove that. The look stays the same, but their licence (OFL) is worth a read first.
43. Works only online. **REJECTED:** offline play (a service worker) adds a cache that can serve stale builds during judging. Not worth the risk now.
44. Safari and Firefox. **OPEN:** only Chrome has been tested (headless). Please open it once in Firefox and Safari.
45. A real phone. **OPEN:** tested in phone emulation only.
46. A slow laptop with integrated graphics. **IN** in part: it starts a few quality steps down on Intel, Apple or mobile GPUs and adjusts while you play. It hasn't been tried on one for real (**OPEN**).
47. No console errors on a full play. **IN:** checked live: 0 errors, 0 warnings and 0 failed downloads, from page load through the first bank.
48. The page must work from the repo sub-path. **IN:** every asset uses relative paths (`base: './'`).
49. Privacy. **IN:** no analytics, no cookies, no accounts. Progress is kept only in the player's own browser.
50. Headphones and audio autoplay. **IN:** sound starts only after the first key press or tap, which is what browsers require.

## What only you can do

- **Mirror (41):** put the game on itch.io: run `npm run build`, zip `dist/`, upload it as an HTML5 game and set "This file will be played in the browser".
- **Other browsers (44):** open the live link once in Firefox and Safari.
- **Real devices (45, 46):** open it on a phone, turned sideways, and on a slow laptop.
