import * as THREE from 'three';
import type { StrikeSide } from './strikes';
import { heightAt } from './terrain';
import { RULES } from '../engine/rules';

/**
 * What is at stake, on the horizon. Each side has a skyline of CITIES small
 * clusters of warm lights: yours to the left, its to the right (the same
 * stretches of horizon the strikes rise from). Every point the other side
 * scores puts one of your cities out: it stutters, flares, and goes dark for
 * the rest of the encounter. A catastrophe puts out every city on both sides.
 *
 * Pure presentation, driven by the director from engine state only.
 */
export const CITIES = RULES.cities;

const SPAN: Record<StrikeSide, [number, number, number]> = {
  // x from, x to, z
  player: [-3900, -800, -5000],
  adversary: [850, 2700, -5400],
};

const VERT = /* glsl */ `
attribute float aCity;
attribute float aSeed;
uniform float uAlive[${CITIES}];
uniform float uTime;
uniform float uPx;
varying float vI;
void main() {
  float alive = uAlive[int(aCity + 0.5)];
  float tw = 0.75 + 0.25 * sin(uTime * (1.3 + aSeed * 2.1) + aSeed * 40.0);
  vI = alive * tw;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPx * (0.7 + aSeed * 0.9) * step(0.001, alive);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying float vI;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = exp(-dot(d, d) * 14.0);
  gl_FragColor = vec4(uColor * a * vI * uIntensity, 1.0);
}`;

interface City {
  /** Displayed brightness 0..1 (animated). */
  shown: number;
  dead: boolean;
  /** Seconds since the kill (for the stutter and flare); -1 if not dying. */
  dying: number;
  glow: THREE.Sprite;
}

class Skyline {
  readonly points: THREE.Points;
  readonly mat: THREE.ShaderMaterial;
  readonly cities: City[] = [];
  /** Order in which cities go dark (scattered, not left to right). */
  readonly order: number[];

  constructor(side: StrikeSide, dot: THREE.Texture, group: THREE.Group) {
    const [x0, x1, z] = SPAN[side];
    const pos: number[] = [];
    const city: number[] = [];
    const seed: number[] = [];
    let s = side === 'player' ? 11 : 29;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let c = 0; c < CITIES; c++) {
      const cx = x0 + ((c + 0.5) / CITIES) * (x1 - x0) + (rnd() - 0.5) * 160;
      const cz = z - rnd() * 500;
      const size = 70 + rnd() * 110;
      const n = 18 + Math.floor(rnd() * 22);
      for (let i = 0; i < n; i++) {
        const r = Math.pow(rnd(), 1.6) * size;
        const a = rnd() * Math.PI * 2;
        const px = cx + Math.cos(a) * r * 1.6, pz = cz + Math.sin(a) * r * 0.6;
        pos.push(px, heightAt(px, pz) + 14 + rnd() * 12 + (r < size * 0.25 ? rnd() * 40 : 0), pz);
        city.push(c);
        seed.push(rnd());
      }
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: new THREE.Color(1.0, 0.62, 0.32).multiplyScalar(1.6), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
      glow.scale.set(size * 5.5, size * 1.5, 1);
      glow.position.set(cx, heightAt(cx, cz) + 40, cz);
      glow.renderOrder = 4;
      group.add(glow);
      this.cities.push({ shown: 1, dead: false, dying: -1, glow });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aCity', new THREE.Float32BufferAttribute(city, 1));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uAlive: { value: new Array(CITIES).fill(1) },
        uTime: { value: 0 },
        uPx: { value: 3 },
        uColor: { value: new THREE.Color(1.0, 0.72, 0.42) },
        uIntensity: { value: 16 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    group.add(this.points);
    // Scattered kill order, fixed per side.
    this.order = [4, 7, 1, 8, 2, 5, 0, 9, 3, 6].slice(0, CITIES);
  }
}

export class Cities {
  readonly group = new THREE.Group();
  private sky: Record<StrikeSide, Skyline>;
  private time = 0;
  /** 0..1 global dimmer (the director sets this from darkness/silence). */
  visibility = 1;

  constructor(dot: THREE.Texture) {
    this.sky = { player: new Skyline('player', dot, this.group), adversary: new Skyline('adversary', dot, this.group) };
  }

  /** How many of this side's cities still have their lights on. */
  alive(side: StrikeSide): number {
    return this.sky[side].cities.filter((c) => !c.dead).length;
  }

  /**
   * Set how many cities this side has left. Cities only ever go dark. With
   * `instant`, no stutter (used when rebuilding a resumed match).
   */
  set(side: StrikeSide, left: number, instant = false) {
    const sk = this.sky[side];
    const kill = this.alive(side) - Math.max(0, Math.min(CITIES, left));
    let k = 0;
    for (const idx of sk.order) {
      if (k >= kill) break;
      const c = sk.cities[idx]!;
      if (c.dead) continue;
      c.dead = true;
      c.dying = instant ? 0 : -0.45 * k; // staggered: one city after another
      if (instant) c.shown = 0;
      k++;
    }
  }

  /** All lights back on (new encounter). */
  reset() {
    for (const sk of Object.values(this.sky)) for (const c of sk.cities) Object.assign(c, { shown: 1, dead: false, dying: -1 });
  }

  update(dt: number, viewportHeight: number) {
    this.time += dt;
    for (const sk of Object.values(this.sky)) {
      const alive = sk.mat.uniforms.uAlive!.value as number[];
      sk.cities.forEach((c, i) => {
        let flare = 0;
        if (c.dead && c.shown > 0) {
          c.dying += dt;
          const t = c.dying;
          if (t < 0) {
            // waiting its turn (staggered kills)
          } else if (t < 0.7) {
            c.shown = Math.sin(t * 46) > 0 ? 1.2 : 0.25; // the stutter of a grid failing
            flare = t < 0.12 ? 2.5 : 0;
          } else {
            c.shown = Math.max(0, c.shown - dt * 1.4);
          }
        }
        alive[i] = c.shown;
        const mat = c.glow.material as THREE.SpriteMaterial;
        mat.opacity = Math.min(1, (0.5 * c.shown + flare) * this.visibility);
        c.glow.visible = mat.opacity > 0.002;
      });
      sk.mat.uniforms.uTime!.value = this.time;
      sk.mat.uniforms.uPx!.value = Math.max(2, viewportHeight / 340);
      sk.mat.uniforms.uIntensity!.value = 16 * this.visibility;
    }
  }
}
