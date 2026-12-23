import * as THREE from 'three';
import { heightAt } from './terrain';

/**
 * Directed camera. Each shot is a deterministic function of its local time.
 * Shots cross-blend with smootherstep; handheld drift is a separate layer that
 * the director can kill instantly (THE SILENCE).
 */
export type ShotName = 'WORLD' | 'VOICE' | 'GAME' | 'COMMIT' | 'SILENCE' | 'SECOND_LIGHT' | 'END';

export interface ShotSample {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

/** Where the player stands. */
export const FIGURE_POS = new THREE.Vector3(-220, 0, 1510);
FIGURE_POS.y = heightAt(FIGURE_POS.x, FIGURE_POS.z);

const MONO_FOCUS = new THREE.Vector3(0, 230, 0);
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ground = (x: number, z: number, up: number) => v(x, heightAt(x, z) + up, z);
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** The axis of the film: from the slit, through the figure, toward the camera. */
export const AXIS = new THREE.Vector3(FIGURE_POS.x, 0, FIGURE_POS.z).normalize();
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3().crossVectors(AXIS.clone().negate(), UP).normalize();
/** Point relative to the figure: `back` metres behind it (away from the slit), `right`, `up`. */
const at = (back: number, right: number, up: number) =>
  FIGURE_POS.clone().addScaledVector(AXIS, back).addScaledVector(RIGHT, right).addScaledVector(UP, up);
const SLIT = (y: number) => v(0, y, 0);

const GAME_POS = () => FIGURE_POS.clone().add(v(12, 2.4, 46));

const SHOTS: Record<ShotName, (t: number) => ShotSample> = {
  // Monumental establishing: low over the dunes, slow lateral dolly; the figure is a speck.
  WORLD: (t) => {
    const k = ease(clamp01(t / 26));
    const pos = ground(-520 + k * 260, 2900 - k * 300, 22 - k * 8);
    return { pos, target: v(-60 + k * 40, 150 + k * 30, 0), fov: 26 };
  },
  // The voice: close behind the figure's shoulder; the monolith rises past the top of frame. Not fully revealed.
  VOICE: (t) => {
    const k = ease(clamp01(t / 30));
    const pos = at(14 - k * 3, 3.2, 0.9);
    return { pos, target: SLIT(75 + k * 25), fov: 30 - k * 3 };
  },
  // The game: medium-wide over the shoulder. Figure lower-left third, monolith centre.
  GAME: (t) => {
    const sway = Math.sin(t * 0.05) * 3;
    const pos = GAME_POS().add(v(sway, 0, 0));
    return { pos, target: v(40, 240, 0), fov: 28 };
  },
  // The commitment: a slow push-in while the player decides.
  COMMIT: (t) => {
    const k = ease(clamp01(t / 14));
    const pos = GAME_POS().lerp(FIGURE_POS.clone().add(v(5, 1.9, 21)), k);
    return { pos, target: v(40 - k * 28, 240 - k * 50, 0), fov: 28 - k * 5 };
  },
  // Locked. The figure stands directly before the slit. Nothing moves.
  SILENCE: () => ({ pos: at(34, 0, 2.0), target: SLIT(190), fov: 26 }),
  // The final pullback: retreating and rising along the axis while the light expands.
  SECOND_LIGHT: (t) => {
    const k = ease(clamp01(t / 34));
    return { pos: at(34 + k * 640, 0, 2.0 + k * 85), target: SLIT(190 + k * 25), fov: 26 + k * 6 };
  },
  END: (t) => {
    const k = clamp01(t / 60);
    return { pos: at(674 + k * 60, 0, 87 + k * 8), target: SLIT(215), fov: 32 };
  },
};

export class CameraRig {
  private current: ShotName = 'WORLD';
  private previous: ShotName | null = null;
  private tCur = 0;
  private tPrev = 0;
  private blend = 1;
  private blendDur = 1;
  private driftTime = 0;
  drift = 1;
  shake = 0;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  get shot(): ShotName {
    return this.current;
  }

  /** Cut (blend=0) or blend over `seconds`. */
  go(shot: ShotName, seconds = 3) {
    if (shot === this.current && this.blend >= 1) return;
    this.previous = seconds > 0 ? this.current : null;
    this.tPrev = this.tCur;
    this.current = shot;
    this.tCur = 0;
    this.blend = seconds > 0 ? 0 : 1;
    this.blendDur = Math.max(0.001, seconds);
  }

  update(dt: number) {
    this.tCur += dt;
    this.tPrev += dt;
    this.driftTime += dt * this.drift;
    if (this.blend < 1) this.blend = Math.min(1, this.blend + dt / this.blendDur);
    const a = SHOTS[this.current](this.tCur);
    let pos = a.pos, target = a.target, fov = a.fov;
    if (this.previous && this.blend < 1) {
      const b = SHOTS[this.previous](this.tPrev);
      const w = ease(this.blend);
      pos = b.pos.clone().lerp(a.pos, w);
      target = b.target.clone().lerp(a.target, w);
      fov = b.fov + (a.fov - b.fov) * w;
    }
    // Handheld layer: low-frequency, sub-degree. Scales to zero for locked shots.
    const t = this.driftTime;
    const d = this.drift;
    const off = v(Math.sin(t * 0.37) * 0.12 + Math.sin(t * 0.91) * 0.05, Math.sin(t * 0.53 + 1) * 0.08, 0).multiplyScalar(d);
    const look = v(Math.sin(t * 0.29 + 2) * 1.6 + Math.sin(t * 0.71) * 0.6, Math.sin(t * 0.41) * 1.1, 0).multiplyScalar(d);
    if (this.shake > 0) {
      off.x += (Math.random() - 0.5) * this.shake * 0.4;
      off.y += (Math.random() - 0.5) * this.shake * 0.4;
    }
    this.camera.position.copy(pos).add(off);
    // Never clip into a dune.
    const floor = heightAt(this.camera.position.x, this.camera.position.z) + 0.8;
    if (this.camera.position.y < floor) this.camera.position.y = floor;
    this.camera.lookAt(target.clone().add(look));
    if (Math.abs(this.camera.fov - fov) > 1e-3) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }
}

export { MONO_FOCUS };
