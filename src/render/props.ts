import * as THREE from 'three';
import { heightAt } from './terrain';
import { softDot } from './textures';

/** The player: a lone, cloaked figure. Deliberately simple — read only as silhouette. */
export function createFigure(): THREE.Group {
  const g = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.03, 0.028, 0.026), roughness: 0.95 });
  // Long coat, slightly flared, ending above the ankles.
  const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 1.05, 14, 1), cloth);
  coat.position.y = 0.78;
  // Chest and shoulders: wide capsule laid horizontally gives a readable shoulder line.
  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.36, 4, 10), cloth);
  chest.position.y = 1.36;
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.34, 4, 8), cloth);
  shoulders.rotation.z = Math.PI / 2;
  shoulders.position.y = 1.5;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), cloth);
  neck.position.y = 1.62;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), cloth);
  head.scale.set(0.9, 1.1, 1.0);
  head.position.y = 1.74;
  const armGeo = new THREE.CapsuleGeometry(0.055, 0.58, 4, 8);
  const armL = new THREE.Mesh(armGeo, cloth);
  armL.position.set(-0.235, 1.17, 0.02);
  armL.rotation.z = 0.05;
  const armR = new THREE.Mesh(armGeo, cloth);
  armR.position.set(0.235, 1.17, 0.02);
  armR.rotation.z = -0.05;
  const legGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.36, 8);
  const legL = new THREE.Mesh(legGeo, cloth);
  legL.position.set(-0.1, 0.18, 0);
  const legR = new THREE.Mesh(legGeo, cloth);
  legR.position.set(0.1, 0.18, 0);
  for (const m of [coat, chest, shoulders, neck, head, armL, armR, legL, legR]) {
    m.castShadow = true;
    g.add(m);
  }
  g.name = 'figure';
  return g;
}

/** Wind-borne dust: camera-local volume of soft motes, forward-scattering in the sun. */
export interface Dust {
  points: THREE.Points;
  update(dt: number, camera: THREE.Camera, wind: number, brightness: number, color: THREE.Color): void;
}

export function createDust(count: number): Dust {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const R = 60;
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() * 2 - 1) * R;
    pos[i * 3 + 1] = Math.random() * 18;
    pos[i * 3 + 2] = (Math.random() * 2 - 1) * R;
    seed[i] = Math.random();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const uniforms = {
    uMap: { value: softDot(64) },
    uOffset: { value: new THREE.Vector3() },
    uCam: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(1, 0.8, 0.6) },
    uBright: { value: 1 },
    uR: { value: R },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSeed; uniform vec3 uOffset; uniform vec3 uCam; uniform float uTime; uniform float uR;
      varying float vA;
      void main(){
        vec3 p = position + uOffset;
        p.xz = mod(p.xz - uCam.xz + uR, 2.0 * uR) - uR + uCam.xz; // wrap around camera
        p.y += sin(uTime * (0.3 + aSeed) + aSeed * 40.0) * 0.6 + uCam.y - 6.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        gl_PointSize = clamp((0.05 + aSeed * 0.08) * 900.0 / d, 0.6, 9.0);
        vA = smoothstep(uR, uR * 0.4, d) * smoothstep(0.5, 3.0, d) * (0.25 + aSeed * 0.75);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uColor; uniform float uBright; varying float vA;
      void main(){ float a = texture2D(uMap, gl_PointCoord).a * vA; gl_FragColor = vec4(uColor * uBright * a, a); }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  let t = 0;
  return {
    points,
    update(dt, camera, wind, brightness, color) {
      t += dt;
      uniforms.uTime.value = t;
      uniforms.uOffset.value.x += wind * dt * 4.0;
      uniforms.uOffset.value.z += wind * dt * 1.2;
      uniforms.uCam.value.copy(camera.position);
      uniforms.uBright.value = brightness;
      uniforms.uColor.value.copy(color);
    },
  };
}

/** Distant beacons on the horizon: the only signs of anyone else, anywhere. */
export interface Beacons {
  points: THREE.Points;
  update(t: number, color: THREE.Color, intensity: number, flicker: number): void;
}

export function createBeacons(): Beacons {
  const spots: [number, number][] = [
    [-5200, -6200], [-3100, -7400], [3900, -6800], [6100, -5100], [-6800, -2600], [7400, -1800],
  ];
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(spots.length * 3);
  const phase = new Float32Array(spots.length);
  spots.forEach(([x, z], i) => {
    pos[i * 3] = x;
    pos[i * 3 + 1] = heightAt(x, z) + 60;
    pos[i * 3 + 2] = z;
    phase[i] = i * 1.7;
  });
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  const uniforms = { uMap: { value: softDot(32) }, uColor: { value: new THREE.Color(1, 0.3, 0.1) }, uI: { value: 1 }, uT: { value: 0 }, uFlicker: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `attribute float aPhase; uniform float uT; uniform float uFlicker; varying float vI;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = 3.0;
        float blink = 0.55 + 0.45 * step(0.0, sin(uT * 0.9 + aPhase));
        float fl = mix(1.0, step(0.35, fract(sin(floor(uT * 9.0) + aPhase * 13.0) * 4375.5)), uFlicker);
        vI = blink * fl; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `uniform sampler2D uMap; uniform vec3 uColor; uniform float uI; varying float vI;
      void main(){ float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(uColor * uI * vI * a * 8.0, a); }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return {
    points,
    update(t, color, intensity, flicker) {
      uniforms.uT.value = t;
      uniforms.uColor.value.copy(color);
      uniforms.uI.value = intensity;
      uniforms.uFlicker.value = flicker;
    },
  };
}
