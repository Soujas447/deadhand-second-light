import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { unpack } from '../src/heat/models';

describe('model loading: packed vertices become plain floats', () => {
  it('denormalizes 16-bit positions and leaves float attributes alone', () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Int16Array([32767, 0, -32767, 16384, 0, 0]), 3, true));
    const uv = new THREE.BufferAttribute(new Float32Array([0.25, 0.5, 1, 0]), 2);
    g.setAttribute('uv', uv);
    unpack(g, 'position', g.attributes.position as THREE.BufferAttribute);
    unpack(g, 'uv', uv);
    const p = g.attributes.position as THREE.BufferAttribute;
    expect(p.array).toBeInstanceOf(Float32Array);
    expect(p.normalized).toBe(false);
    expect(p.getX(0)).toBeCloseTo(1, 4);
    expect(p.getZ(0)).toBeCloseTo(-1, 4);
    expect(p.getX(1)).toBeCloseTo(0.5, 3);
    expect(g.attributes.uv).toBe(uv);
    // after unpacking, baking a transform no longer clips at ±1
    g.applyMatrix4(new THREE.Matrix4().makeScale(10, 10, 10));
    expect((g.attributes.position as THREE.BufferAttribute).getX(0)).toBeCloseTo(10, 3);
  });
});
