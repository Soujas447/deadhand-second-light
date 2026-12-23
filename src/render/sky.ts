import * as THREE from 'three';

/**
 * Analytic sky shared by the atmosphere pass (for sky pixels) and by the
 * environment-map scene (so obsidian reflections match the sky exactly).
 */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uHorizonGlowColor;
uniform float uHorizonGlow;
uniform vec3 uSecondDir;
uniform vec3 uSecondColor;
uniform float uSecondIntensity;
uniform float uSecondRadius;
uniform float uStars;
uniform float uTime;

float skyHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }

vec3 skyColor(vec3 dir) {
  float y = dir.y;
  float h = clamp(y, 0.0, 1.0);
  // Gradient: wide horizon band compressing upward.
  vec3 col = mix(uHorizon, uZenith, pow(smoothstep(0.0, 0.32, h), 0.55));
  col = mix(col, uZenith * 0.55, smoothstep(0.35, 1.0, h));
  // Below horizon: fade to ground haze colour.
  col = mix(col, uGround, smoothstep(0.0, -0.08, y));
  // Thin, hot horizon line (state-driven).
  float line = exp(-abs(y) * 140.0) * 0.6 + exp(-abs(y) * 22.0) * 0.4;
  col += uHorizonGlowColor * uHorizonGlow * line;
  // Sun: disk + Mie halo + broad forward glow.
  float mu = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * uSunIntensity * (pow(mu, 3000.0) * 40.0 + pow(mu, 90.0) * 1.2 + pow(mu, 8.0) * 0.18);
  // Second Light: point that can expand to flood the sky.
  float s = max(dot(dir, uSecondDir), 0.0);
  float core = pow(s, mix(9000.0, 6.0, uSecondRadius));
  float halo = pow(s, mix(400.0, 1.5, uSecondRadius));
  col += uSecondColor * uSecondIntensity * (core * 30.0 + halo * 1.5 + uSecondRadius * uSecondRadius * 0.6);
  // Sparse, faint stars high in the sky.
  if (uStars > 0.0 && y > 0.05) {
    vec3 cell = floor(dir * 420.0);
    float r = skyHash(cell);
    float star = step(0.9985, r) * smoothstep(0.05, 0.35, y);
    col += vec3(0.9, 0.92, 1.0) * star * uStars * (0.4 + 0.6 * sin(uTime * 1.3 + r * 50.0) * 0.5 + 0.3);
  }
  return col;
}
`;

export interface SkyUniforms {
  [k: string]: THREE.IUniform;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uSunIntensity: THREE.IUniform<number>;
  uZenith: THREE.IUniform<THREE.Color>;
  uHorizon: THREE.IUniform<THREE.Color>;
  uGround: THREE.IUniform<THREE.Color>;
  uHorizonGlowColor: THREE.IUniform<THREE.Color>;
  uHorizonGlow: THREE.IUniform<number>;
  uSecondDir: THREE.IUniform<THREE.Vector3>;
  uSecondColor: THREE.IUniform<THREE.Color>;
  uSecondIntensity: THREE.IUniform<number>;
  uSecondRadius: THREE.IUniform<number>;
  uStars: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
}

export function createSkyUniforms(): SkyUniforms {
  return {
    uSunDir: { value: new THREE.Vector3(0, 0.1, -1).normalize() },
    uSunColor: { value: new THREE.Color(1, 0.6, 0.3) },
    uSunIntensity: { value: 1 },
    uZenith: { value: new THREE.Color(0.02, 0.025, 0.035) },
    uHorizon: { value: new THREE.Color(0.5, 0.32, 0.18) },
    uGround: { value: new THREE.Color(0.2, 0.14, 0.1) },
    uHorizonGlowColor: { value: new THREE.Color(1, 0.5, 0.2) },
    uHorizonGlow: { value: 0.3 },
    uSecondDir: { value: new THREE.Vector3(0, 0.03, -1).normalize() },
    uSecondColor: { value: new THREE.Color(1, 0.95, 0.85) },
    uSecondIntensity: { value: 0 },
    uSecondRadius: { value: 0 },
    uStars: { value: 0.3 },
    uTime: { value: 0 },
  };
}

/** Sphere used only to bake the PMREM environment for reflections. */
export function createEnvSkyScene(u: SkyUniforms): THREE.Scene {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `${SKY_GLSL}\nvarying vec3 vDir; void main(){ gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), mat));
  return scene;
}
