import { describe, expect, it } from 'vitest';
import { SETTINGS, changeSetting, menuHtml } from '../src/heat/menu';
import { ACTIONS, defaultAccess } from '../src/heat/access';

describe('heat menu', () => {
  it('every row in the menu is a setting that changes something', () => {
    const html = menuHtml(defaultAccess(false), 'settings', null, '');
    const rows = [...html.matchAll(/data-act="set:(\w+)"/g)].map((m) => m[1]);
    expect(rows.sort()).toEqual([...SETTINGS].sort());
    for (const k of rows) {
      const a = defaultAccess(false);
      const before = JSON.stringify(a);
      expect(changeSetting(a, k!, 1) || changeSetting(a, k!, -1)).toBe(true);
      // a level at its top only moves one way: try both
      if (JSON.stringify(a) === before) changeSetting(a, k!, -1);
      expect(JSON.stringify(a)).not.toBe(before);
    }
    expect(changeSetting(defaultAccess(false), 'nonsense', 1)).toBe(false);
  });

  it('lists every remappable action and says which one is waiting for a key', () => {
    const html = menuHtml(defaultAccess(false), 'pause', 'nitro', '');
    for (const k of ACTIONS) expect(html).toContain(`data-act="bind:${k}"`);
    expect(html).toContain('PRESS A KEY');
    expect(html).toContain('data-act="resume"');
    expect(menuHtml(defaultAccess(false), 'settings', null, '')).toContain('data-act="back"');
  });

  it('toggles flip back and levels stay in range', () => {
    const a = defaultAccess(false);
    changeSetting(a, 'contrast', 1);
    changeSetting(a, 'contrast', 1);
    expect(a.contrast).toBe(defaultAccess(false).contrast);
    for (let i = 0; i < 20; i++) changeSetting(a, 'volume', 1);
    expect(a.volume).toBeLessThanOrEqual(1);
    for (let i = 0; i < 20; i++) changeSetting(a, 'volume', -1);
    expect(a.volume).toBeGreaterThanOrEqual(0);
  });
});
