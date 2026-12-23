import * as THREE from 'three';

/**
 * Visual state system. The world is a readout of the psychological conflict:
 *   TRUST      warm amber, calm horizon, soft contrast
 *   SUSPICION  colder shadows, heat shimmer, flickering distant beacons
 *   PRESSURE   harder contrast, vermilion creeping into highlights, faster wind
 *   ESCALATION darker sky, monolith seams burning vermilion, heavier haze
 * plus dramatic overrides for REVEAL (darkness, stillness) and SECOND LIGHT.
 * Signals come only from real game state (see director/signals.ts).
 */
const C = (r: number, g: number, b: number) => new THREE.Color(r, g, b);

export interface VisualParams {
  sunColor: THREE.Color; sunIntensity: number; sunLight: number; sunElevation: number; sunAzimuth: number;
  zenith: THREE.Color; horizon: THREE.Color; ground: THREE.Color; horizonGlowColor: THREE.Color; horizonGlow: number;
  fogColor: THREE.Color; fogDensity: number; fogFalloff: number; inscatter: number; shafts: number; shaftColor: THREE.Color;
  secondColor: THREE.Color; secondIntensity: number; secondRadius: number; secondLight: number;
  stars: number;
  exposure: number; bloom: number; lift: THREE.Color; gamma: THREE.Color; gain: THREE.Color; saturation: number; contrast: number;
  shadowTint: THREE.Color; highTint: THREE.Color; vignette: number; grain: number; shimmer: number; aberration: number;
  fade: number; fadeColor: THREE.Color; letterbox: number;
  seams: number; slitColor: THREE.Color; slitIntensity: number;
  dustBright: number; wind: number;
  beaconColor: THREE.Color; beaconIntensity: number; beaconFlicker: number;
  ambient: number; envIntensity: number;
  drift: number; // camera handheld amount
}

export const BASE: VisualParams = {
  sunColor: C(1.0, 0.58, 0.3), sunIntensity: 1.25, sunLight: 3.4, sunElevation: 6.5, sunAzimuth: 27,
  zenith: C(0.035, 0.038, 0.045), horizon: C(0.6, 0.4, 0.25), ground: C(0.24, 0.16, 0.1), horizonGlowColor: C(1.0, 0.52, 0.22), horizonGlow: 0.55,
  fogColor: C(0.3, 0.2, 0.13), fogDensity: 0.00012, fogFalloff: 0.006, inscatter: 1.0, shafts: 0.55, shaftColor: C(1.0, 0.62, 0.32),
  secondColor: C(1.0, 0.96, 0.9), secondIntensity: 0, secondRadius: 0, secondLight: 0,
  stars: 0,
  exposure: 1.05, bloom: 0.9, lift: C(0.012, 0.01, 0.01), gamma: C(1.0, 0.98, 0.96), gain: C(1.02, 0.99, 0.95), saturation: 0.82, contrast: 1.08,
  shadowTint: C(0.0, 0.004, 0.01), highTint: C(0.02, 0.008, 0.0), vignette: 0.55, grain: 0.035, shimmer: 0.15, aberration: 0.6,
  fade: 0, fadeColor: C(0, 0, 0), letterbox: 1,
  seams: 0, slitColor: C(1.0, 0.25, 0.08), slitIntensity: 0,
  dustBright: 0.6, wind: 1.0,
  beaconColor: C(1.0, 0.42, 0.14), beaconIntensity: 0.6, beaconFlicker: 0,
  ambient: 0.35, envIntensity: 1.0,
  drift: 1,
};

type Delta = Partial<VisualParams>;

const TRUST: Delta = {
  sunColor: C(1.0, 0.66, 0.36), horizon: C(0.66, 0.42, 0.24), horizonGlow: 0.75, exposure: 1.12, saturation: 0.88, contrast: 1.03,
  highTint: C(0.03, 0.015, 0.0), shimmer: 0.05, wind: 0.7, beaconColor: C(1.0, 0.62, 0.3),
};
const SUSPICION: Delta = {
  sunColor: C(0.88, 0.62, 0.48), horizon: C(0.4, 0.3, 0.24), fogColor: C(0.2, 0.17, 0.15), shadowTint: C(0.0, 0.012, 0.03),
  saturation: 0.66, shimmer: 1.0, beaconFlicker: 1, beaconColor: C(0.75, 0.8, 1.0), exposure: 0.96, aberration: 1.2,
};
const PRESSURE: Delta = {
  contrast: 1.22, horizonGlowColor: C(1.0, 0.26, 0.1), horizonGlow: 0.9, highTint: C(0.045, 0.0, 0.0), wind: 2.0, dustBright: 0.9,
  vignette: 0.72, seams: 0.25, shafts: 0.75, sunColor: C(1.0, 0.45, 0.22),
};
const ESCALATION: Delta = {
  zenith: C(0.008, 0.008, 0.012), horizon: C(0.42, 0.2, 0.11), fogDensity: 0.0002, fogColor: C(0.22, 0.11, 0.07), seams: 1.0,
  sunIntensity: 0.9, sunLight: 2.6, exposure: 0.94, slitIntensity: 0.4, saturation: 0.78, beaconColor: C(1.0, 0.18, 0.06), beaconIntensity: 1.1,
};
/** The reveal: the horizon goes almost black and the world holds its breath. */
const REVEAL_DARK: Delta = {
  sunIntensity: 0.0, sunLight: 0.05, horizonGlow: 0.1, horizonGlowColor: C(0.6, 0.4, 0.3), horizon: C(0.12, 0.095, 0.08), ground: C(0.02, 0.016, 0.012), zenith: C(0.002, 0.002, 0.003),
  fogColor: C(0.015, 0.012, 0.01), shafts: 0, exposure: 0.9, ambient: 0.03, envIntensity: 0.1, dustBright: 0.05, beaconIntensity: 0, stars: 0.5, wind: 0, drift: 0,
  seams: 0, shimmer: 0, slitIntensity: 0.12,
};

export type Ending = 'CATASTROPHE' | 'SURVIVAL';

export interface VisualSignals {
  trust: number; suspicion: number; pressure: number; escalation: number;
  /** 0..1 darkness for the reveal / silence */
  reveal: number;
  /** Second Light progress 0..1 and its type */
  secondLight: number;
  ending: Ending | null;
  /** 0..1 fade to black (opening/closing) */
  fade: number;
  /** Brief vermilion flare in the slit when the adversary has just escalated */
  slitFlare: number;
}

function lerpParams(out: VisualParams, from: VisualParams, to: Delta, w: number): void {
  if (w <= 0) return;
  for (const k of Object.keys(to) as (keyof VisualParams)[]) {
    const tv = to[k];
    const fv = from[k];
    if (tv instanceof THREE.Color && fv instanceof THREE.Color) (out[k] as THREE.Color).copy(fv).lerp(tv, w);
    else if (typeof tv === 'number' && typeof fv === 'number') (out[k] as number) = fv + (tv - fv) * w;
  }
}

export function cloneParams(p: VisualParams): VisualParams {
  const o = {} as Record<string, unknown>;
  for (const [k, v] of Object.entries(p)) o[k] = v instanceof THREE.Color ? v.clone() : v;
  return o as unknown as VisualParams;
}

export function targetParams(s: VisualSignals): VisualParams {
  const p = cloneParams(BASE);
  lerpParams(p, p, TRUST, clamp01(s.trust) * 0.9);
  lerpParams(p, p, SUSPICION, clamp01(s.suspicion) * 0.85);
  lerpParams(p, p, PRESSURE, clamp01(s.pressure));
  lerpParams(p, p, ESCALATION, clamp01(s.escalation));
  lerpParams(p, p, REVEAL_DARK, clamp01(s.reveal));
  if (s.secondLight > 0 && s.ending) applySecondLight(p, s.secondLight, s.ending);
  if (s.slitFlare > 0) {
    p.slitIntensity = Math.max(p.slitIntensity, s.slitFlare * 3);
    p.slitColor.set(1.0, 0.2, 0.06);
  }
  p.fade = Math.max(p.fade, s.fade);
  return p;
}

/**
 * SECOND LIGHT. Progress 0..1:
 *   0.00-0.15  a single point of light appears in the slit
 *   0.15-0.55  it expands across the horizon
 *   0.55-1.00  CATASTROPHE: white flood, then ash.  SURVIVAL: a pale gold dawn settles.
 */
function applySecondLight(p: VisualParams, t: number, ending: Ending) {
  const appear = smooth(0, 0.15, t);
  const expand = smooth(0.12, 0.55, t);
  const settle = smooth(0.55, 1.0, t);
  p.secondIntensity = appear * 1.2 + expand * (ending === 'CATASTROPHE' ? 9 : 1.1);
  p.secondRadius = expand * (ending === 'CATASTROPHE' ? 1.0 : 0.3);
  p.slitIntensity = Math.max(p.slitIntensity, appear * 6 * (1 - settle * 0.6));
  p.shafts = 0.4 + expand * 1.1;
  p.drift = 0;
  if (ending === 'CATASTROPHE') {
    p.secondColor.set(1.0, 0.93, 0.82);
    p.slitColor.set(1.0, 0.85, 0.65);
    p.shaftColor.set(1.0, 0.9, 0.78);
    p.fogColor.lerp(C(0.9, 0.82, 0.72), expand * (1 - settle * 0.85));
    p.exposure += expand * 0.7 * (1 - settle);
    p.fade = Math.max(p.fade, smooth(0.42, 0.56, t) * (1 - smooth(0.58, 0.8, t)) * 0.92);
    p.fadeColor.set(1, 0.97, 0.92);
    // Ash afterwards: desaturated, cold, dim.
    p.saturation = 0.82 - settle * 0.6;
    p.zenith.lerp(C(0.03, 0.03, 0.03), settle);
    p.horizon.lerp(C(0.22, 0.2, 0.19), settle);
    p.fogColor.lerp(C(0.16, 0.15, 0.145), settle);
    p.sunLight = 0.6 + (1 - settle) * 4;
    p.sunColor.set(0.9, 0.86, 0.82);
    p.sunIntensity = 0;
    p.sunAzimuth = 8.3;
    p.sunElevation = 2.0;
    p.dustBright = 0.4 + settle * 1.4;
    p.secondIntensity *= 1 - settle * 0.85;
  } else {
    p.secondColor.set(1.0, 0.78, 0.5);
    p.slitColor.set(1.0, 0.8, 0.55);
    p.shaftColor.set(1.0, 0.74, 0.46);
    p.horizon.lerp(C(0.74, 0.47, 0.26), expand);
    // The dusk sun is gone; the key light now comes from the slit itself, so the
    // monolith's shadow falls straight down the axis, over the figure.
    p.sunIntensity = 0;
    p.sunAzimuth = 8.3;
    p.sunElevation = 1.2 + settle * 2.5;
    p.saturation = 0.86;
    p.horizonGlowColor.set(1.0, 0.7, 0.4);
    p.horizonGlow = 0.2 + expand * 1.0;
    p.zenith.lerp(C(0.05, 0.06, 0.08), settle);
    p.fogColor.lerp(C(0.3, 0.21, 0.13), expand);
    p.sunLight = 0.2 + expand * 2.6;
    p.sunColor.set(1.0, 0.74, 0.48);
    p.exposure = 0.95 + settle * 0.12;
    p.envIntensity = 0.2;
    p.ambient = 0.1 + expand * 0.3;
    p.stars *= 1 - expand;
  }
}

/** Exponential smoothing of current params toward target. */
export function approach(cur: VisualParams, target: VisualParams, dt: number, rate: number): void {
  const w = 1 - Math.exp(-dt * rate);
  lerpParams(cur, cur, target, w);
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
function smooth(a: number, b: number, x: number) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
