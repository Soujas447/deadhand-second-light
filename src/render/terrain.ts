import * as THREE from 'three';
import { sandRippleNormal } from './textures';

/**
 * Deep desert: large, slow dune forms. The height function is analytic so the
 * figure and camera can be placed exactly on the surface.
 */
export function heightAt(x: number, z: number): number {
  // Transverse dunes: sharp ridged crests (1-|sin|) running diagonally across the
  // view, domain-warped so no two crests are parallel. Low sun carves them.
  const warp = Math.sin(z * 0.0011 + x * 0.0004) * 2.2 + Math.sin(x * 0.0017) * 0.8;
  const ph1 = (x * 0.62 + z * 0.78) * 0.0042 + warp;
  const ridge1 = Math.pow(1 - Math.abs(Math.sin(ph1)), 1.6);
  const ph2 = (x * 0.9 - z * 0.42) * 0.0095 + warp * 1.7;
  const ridge2 = Math.pow(1 - Math.abs(Math.sin(ph2)), 2.0);
  const swell = Math.sin(z * 0.0009 + 1.3) * Math.cos(x * 0.0007) * 30;
  const fine = Math.sin(x * 0.019 + z * 0.006) * 0.8 + Math.sin(z * 0.023 - x * 0.004) * 0.6;
  const h = ridge1 * 38 + ridge2 * 9 + swell + fine;
  // Flatten into a vast pan around the monolith so it stands on level ground.
  const r = Math.hypot(x, z);
  const pan = THREE.MathUtils.smoothstep(r, 420, 1250);
  return h * pan - 4 * (1 - pan);
}

export function createTerrain(segments: number): THREE.Mesh {
  const size = 16000;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  // Non-uniform density: compress vertices toward the playable region (z>0 near camera).
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), z = pos.getZ(i);
    const k = (v: number) => Math.sign(v) * Math.pow(Math.abs(v) / (size / 2), 1.9) * (size / 2);
    x = k(x);
    z = k(z - 1500) + 1500;
    pos.setXYZ(i, x, heightAt(x, z), z);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const normalMap = sandRippleNormal(512);
  normalMap.repeat.set(900, 900);
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0.46, 0.38, 0.3),
    roughness: 0.93,
    metalness: 0,
    normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
  });
  // Distance-faded ripple normals avoid shimmering at grazing angles, plus a
  // subtle sparkle term so sand reads as granular in the low sun.
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float camDist = length(vWPos - cameraPosition);
          float fade = 1.0 - smoothstep(60.0, 900.0, camDist);
          normal = normalize(mix(nonPerturbedNormal, normal, fade));
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float n = fract(sin(dot(floor(vWPos.xz * 1.7), vec2(12.9898, 78.233))) * 43758.5453);
          float tone = sin(vWPos.x * 0.0021 + sin(vWPos.z * 0.0013) * 1.6) * 0.5 + 0.5;
          diffuseColor.rgb *= mix(0.86, 1.08, tone) * mix(0.96, 1.04, n);
        }`,
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'terrain';
  return mesh;
}
