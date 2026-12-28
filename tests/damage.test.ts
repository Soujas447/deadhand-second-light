import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CarDamage } from '../src/heat/damage';

function carBox() {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.2, 4.6, 8, 6, 24).translate(0, 0.7, 0), new THREE.MeshStandardMaterial());
  g.add(m);
  return { g, m };
}
const zs = (m: THREE.Mesh) => {
  const a = (m.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
  let front = -Infinity;
  let back = Infinity;
  for (let i = 2; i < a.length; i += 3) {
    front = Math.max(front, a[i]!);
    back = Math.min(back, a[i]!);
  }
  return { front, back };
};

describe('heat crash damage', () => {
  it('a head-on hit pushes the nose in, harder hits further, and leaves the tail alone', () => {
    const soft = carBox();
    const hard = carBox();
    const ds = new CarDamage(soft.g, () => true, true);
    const dh = new CarDamage(hard.g, () => true, true);
    ds.hit(0, -1, 0.2, 0.3);
    dh.hit(0, -1, 1, 0.3);
    const s = zs(soft.m);
    const h = zs(hard.m);
    expect(s.front).toBeLessThan(2.3);
    expect(h.front).toBeLessThan(s.front);
    expect(2.3 - h.front).toBeLessThanOrEqual(0.43);
    expect(h.back).toBeCloseTo(-2.3, 5);
    expect(dh.level).toBeGreaterThan(ds.level);
  });
  it('a repair pulls it back out, a reset makes it new', () => {
    const c = carBox();
    const d = new CarDamage(c.g, () => true, true);
    d.hit(0, -1, 1, 0.5);
    const hit = zs(c.m).front;
    d.repair(0.5);
    const half = zs(c.m).front;
    expect(half).toBeGreaterThan(hit);
    d.reset();
    expect(zs(c.m).front).toBeCloseTo(2.3, 5);
    expect(d.level).toBe(0);
  });
});
