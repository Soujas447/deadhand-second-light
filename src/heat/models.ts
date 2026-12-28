/**
 * Loading the glTF models: meshopt-compressed files with WebP textures, unpacked to plain
 * floats on load so the game can bake, merge and dent their geometry.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * Every model ships meshopt-compressed with WebP textures (about a quarter of the original download).
 * Meshopt stores vertices as small integers; the game bakes transforms into geometry, merges it and
 * dents it on crashes, all of which need plain floats, so every attribute is unpacked once on load.
 */
export class ModelLoader {
  private gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  async loadAsync(url: string) {
    const gltf = await this.gl.loadAsync(url);
    const done = new Set<THREE.BufferGeometry>();
    for (const root of gltf.scenes)
      root.traverse((o) => {
        const g = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry : null;
        if (!g || done.has(g)) return;
        done.add(g);
        for (const [name, a] of Object.entries(g.attributes)) unpack(g, name, a);
      });
    return gltf;
  }
}

/** Replace a packed (integer, normalized or interleaved) attribute with a plain Float32 copy. */
export function unpack(g: THREE.BufferGeometry, name: string, a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const plain = !(a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && a.array instanceof Float32Array && !a.normalized;
  if (plain) return;
  const k = a.itemSize;
  const f = new Float32Array(a.count * k);
  for (let i = 0; i < a.count; i++) {
    f[i * k] = a.getX(i);
    if (k > 1) f[i * k + 1] = a.getY(i);
    if (k > 2) f[i * k + 2] = a.getZ(i);
    if (k > 3) f[i * k + 3] = a.getW(i);
  }
  g.setAttribute(name, new THREE.BufferAttribute(f, k));
}

export function gltfLoader(): ModelLoader {
  return new ModelLoader();
}
