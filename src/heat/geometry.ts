/**
 * Small geometry and material helpers for the city: walls with metre-true UVs, sign boards,
 * soft light shafts, boxes.
 */
import * as THREE from 'three';

/** A sign board quad facing (nx, nz), showing atlas cell i; a blade sign turns the text upright. */
export function signGeo(x: number, y: number, z: number, nx: number, nz: number, w: number, h: number, i: number, blade: boolean): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const u0 = (i % 2) * 0.5 + 0.004;
  const u1 = u0 + 0.5 - 0.008;
  const v1 = 1 - (Math.floor(i / 2) * 96) / 1024 - 0.006;
  const v0 = v1 - 96 / 1024 + 0.012;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) {
    const a = uv.getX(k);
    const b = uv.getY(k);
    // blade signs read top to bottom
    if (blade) uv.setXY(k, u0 + (1 - b) * (u1 - u0), v0 + a * (v1 - v0));
    else uv.setXY(k, u0 + a * (u1 - u0), v0 + b * (v1 - v0));
  }
  g.rotateY(Math.atan2(nx, nz));
  g.translate(x, y, z);
  return g.toNonIndexed();
}

/** Four walls of a box as one non-indexed geometry, UVs in metres / tile so textures stay to scale. */
export function wallsGeo(x0: number, z0: number, w: number, d: number, y0: number, y1: number, u0: number, tw: number, th: number): THREE.BufferGeometry {
  const x1 = x0 + w;
  const z1 = z0 + d;
  const faces: [number, number, number, number, number, number][] = [
    // ax, az, bx, bz, nx, nz : a is the left edge seen from outside
    [x1, z0, x0, z0, 0, -1],
    [x1, z1, x1, z0, 1, 0],
    [x0, z1, x1, z1, 0, 1],
    [x0, z0, x0, z1, -1, 0],
  ];
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  let u = u0;
  for (const [ax, az, bx, bz, nx, nz] of faces) {
    const len = Math.hypot(bx - ax, bz - az);
    const ua = u / tw;
    const ub = (u + len) / tw;
    const va = 0;
    const vb = (y1 - y0) / th;
    const quad: [number, number, number, number, number][] = [
      [ax, y0, az, ua, va],
      [bx, y0, bz, ub, va],
      [bx, y1, bz, ub, vb],
      [ax, y1, az, ua, vb],
    ];
    // check winding against the outward normal
    const e1 = [bx - ax, 0, bz - az];
    const e2 = [0, y1 - y0, 0];
    const cx = e1[1]! * e2[2]! - e1[2]! * e2[1]!;
    const cz = e1[0]! * e2[1]! - e1[1]! * e2[0]!;
    const order = cx * nx + cz * nz >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of order) {
      const q = quad[i]!;
      pos.push(q[0], q[1], q[2]);
      nor.push(nx, 0, nz);
      uv.push(q[3], q[4]);
    }
    u += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** A soft light shaft: bright where you look across it, fading at the edges and toward its far end. */
export function softBeamMat(color: THREE.Color, strength: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { col: { value: color }, strength: { value: strength } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 col; uniform float strength; varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ float face = abs(dot(normalize(vN), normalize(vV)));
        float a = strength * pow(face, 2.5) * (1.0 - smoothstep(0.35, 1.0, vY)) * smoothstep(0.0, 0.04, vY);
        gl_FragColor = vec4(col * a, 1.0); }`,
  });
}

/**
 * A street lamp's light shaft (instanced): bright down the middle, soft at the edges, fading at the
 * ground and fading out when the camera is close, so a cone you drive past never shows as a flat slab.
 */
export function lampShaftMat(color: THREE.Color, strength: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: { col: { value: color }, strength: { value: strength } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY; varying float vD;
      void main(){
        vY = uv.y;
        vec4 wp = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          n = mat3(instanceMatrix) * n;
        #endif
        vec4 mv = modelViewMatrix * wp;
        vN = normalize(normalMatrix * n);
        vV = normalize(-mv.xyz);
        vD = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 col; uniform float strength; varying vec3 vN; varying vec3 vV; varying float vY; varying float vD;
      void main(){
        float face = abs(dot(normalize(vN), normalize(vV)));
        float a = strength * pow(face, 3.0) * smoothstep(0.0, 0.35, vY) * (0.35 + 0.65 * vY) * smoothstep(7.0, 16.0, vD);
        gl_FragColor = vec4(col * a, 1.0);
      }`,
  });
}

export function boxAt(cx: number, cy: number, cz: number, w: number, h: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(cx, cy, cz).toNonIndexed();
}
