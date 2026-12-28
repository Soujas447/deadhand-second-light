/**
 * The HEAT pause and settings menu as data: its HTML from the current settings, and what each setting
 * does when changed. No DOM, sound or game state here, so it is tested headless (tests/menu.test.ts).
 */
import { ACTIONS, ACTION_NAME, SPEEDS, TEXTS, cycle, keyLabel, stepLevel, type Access, type Action } from './access';

export type MenuMode = 'pause' | 'settings';

/** The setting keys a menu row can change (`data-act="set:<key>"`). */
export const SETTINGS = ['volume', 'music', 'effects', 'voice', 'guide', 'contrast', 'lights', 'motion', 'text', 'speed', 'autogas'] as const;
export type Setting = (typeof SETTINGS)[number];

/** Change one setting one step (dir -1 or 1). Toggles ignore the direction. */
export function changeSetting(a: Access, k: string, dir: number): boolean {
  if (k === 'volume') a.volume = stepLevel(a.volume, dir);
  else if (k === 'music') a.music = stepLevel(a.music, dir);
  else if (k === 'effects') a.effects = stepLevel(a.effects, dir);
  else if (k === 'voice') a.voice = stepLevel(a.voice, dir);
  else if (k === 'guide') a.guide = !a.guide;
  else if (k === 'contrast') a.contrast = !a.contrast;
  else if (k === 'autogas') a.autoGas = !a.autoGas;
  else if (k === 'lights') a.calmLights = !a.calmLights;
  else if (k === 'motion') a.calmMotion = !a.calmMotion;
  else if (k === 'speed') a.speed = cycle(SPEEDS, a.speed as (typeof SPEEDS)[number], dir);
  else if (k === 'text') a.text = cycle(TEXTS, a.text as (typeof TEXTS)[number], dir);
  else return false;
  return true;
}

/** The whole menu, grouped SOUND / SEEING / PLAYING, plus the key table. */
export function menuHtml(a: Access, mode: MenuMode, binding: Action | null, bindMsg: string): string {
  const pc = (v: number) => `${Math.round(v * 100)}%`;
  const onOff = (v: boolean) => (v ? 'ON' : 'OFF');
  const groups: [string, [string, string, string, string][]][] = [
    ['SOUND', [
      ['volume', 'VOLUME', pc(a.volume), 'everything'],
      ['music', 'MUSIC', pc(a.music), ''],
      ['effects', 'EFFECTS', pc(a.effects), 'engine, sirens, crashes'],
      ['voice', 'POLICE VOICE', pc(a.voice), 'the radio (its words are always on screen too)'],
      ['guide', 'SOUND GUIDE', onOff(a.guide), 'a ping from where to drive: high ahead, low behind, left or right'],
    ]],
    ['SEEING', [
      ['contrast', 'HIGH CONTRAST', onOff(a.contrast), 'grey city, bold markers on police, roadblocks and your goal'],
      ['lights', 'FLASHING LIGHTS', a.calmLights ? 'CALM' : 'FULL', 'calm: slow police strobes, no lightning or impact flashes'],
      ['motion', 'CAMERA MOTION', a.calmMotion ? 'CALM' : 'FULL', 'calm: no shake, speed blur, speed lines or grain'],
      ['text', 'TEXT SIZE', pc(a.text), 'HUD and menus'],
    ]],
    ['PLAYING', [
      ['speed', 'GAME SPEED', pc(a.speed), 'slows cars, police and timers, for more time to react'],
      ['autogas', 'AUTO THROTTLE', onOff(a.autoGas), 'the car goes by itself, you only steer (brake still works)'],
    ]],
  ];
  const row = ([k, l, v, d]: [string, string, string, string]) =>
    `<button class="srow" data-act="set:${k}" aria-label="${l}: ${v}.${d ? ` ${d}.` : ''} Left or right to change."><span>${l}${d ? `<small>${d}</small>` : ''}</span><b><i>‹</i>${v}<i>›</i></b></button>`;
  const top: [string, string][] = mode === 'pause' ? [['resume', 'RESUME'], ['restart', 'RESTART THE NIGHT'], ['quit', 'QUIT TO TITLE']] : [['back', 'BACK']];
  const PAD: Record<Action, string> = { left: 'left stick', right: 'left stick', up: 'RT', down: 'LT', drift: 'A', nitro: 'X or RB', ghost: 'Y', reset: 'B', mute: '' };
  const ARROW: Partial<Record<Action, string>> = { left: '←', right: '→', up: '↑', down: '↓', nitro: 'R-SHIFT' };
  const keyRows = ACTIONS.map((k) => {
    const now = binding === k;
    const v = now ? 'PRESS A KEY…' : keyLabel(a.binds[k]);
    return `<tr><td>${ACTION_NAME[k]}</td><td><button class="kb${now ? ' wait' : ''}" data-act="bind:${k}" aria-label="${ACTION_NAME[k]}: ${v}. Enter to change.">${v}</button>${ARROW[k] ? `<span class="alt">or ${ARROW[k]}</span>` : ''}</td><td>${PAD[k]}</td></tr>`;
  }).join('');
  const fixedRows = `<tr><td>Call your shot</td><td><kbd>1 2 3 4</kbd></td><td>D-pad ↑ → ↓ ←</td></tr><tr><td>Pause</td><td><kbd>ESC · P</kbd></td><td>START</td></tr>`;
  return `<div class="hmenu" role="dialog" aria-modal="true" aria-label="${mode === 'pause' ? 'Paused' : 'Settings'}">
    <div class="ak">${mode === 'pause' ? 'PAUSED · THE CITY WAITS' : 'SETTINGS'}</div>
    <div class="mbtns">${top.map(([k, l]) => `<button data-act="${k}">${l}</button>`).join('')}</div>
    <div class="mcols"><div class="mset">${groups.map(([h, rs]) => `<div class="lh">${h}</div>${rs.map(row).join('')}`).join('')}</div>
    <div class="mkeys"><div class="lh">CONTROLS · CLICK A KEY TO CHANGE IT</div><table>${keyRows}${fixedRows}</table>
      <div class="bindmsg" aria-live="polite">${binding ? `Press the new key for ${ACTION_NAME[binding]} · ESC to cancel` : bindMsg}</div>
      <button class="kreset" data-act="keys:reset">RESET KEYS</button></div></div>
    <div class="small">↑ ↓ move · ← → change · ENTER choose · ESC ${mode === 'pause' ? 'resume' : 'back'} · mouse, touch and controllers work</div></div>`;
}
