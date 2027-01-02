/** Procedural textures: nothing is downloaded, and the same every time. */
import * as THREE from 'three';

function random(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

/** Tiling value noise on a size by size grid, 0 to 1. */
function noise(size: number, cellsX: number, cellsY: number, seed: number): Float32Array {
  const next = random(seed);
  const grid = Float32Array.from({ length: cellsX * cellsY }, next);
  const out = new Float32Array(size * size);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cellsY;
    const y0 = Math.floor(gy);
    const y1 = (y0 + 1) % cellsY;
    const ty = smooth(gy - y0);
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cellsX;
      const x0 = Math.floor(gx);
      const x1 = (x0 + 1) % cellsX;
      const tx = smooth(gx - x0);
      const a = grid[y0 * cellsX + x0] * (1 - tx) + grid[y0 * cellsX + x1] * tx;
      const b = grid[y1 * cellsX + x0] * (1 - tx) + grid[y1 * cellsX + x1] * tx;
      out[y * size + x] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

function texture(size: number, colour: boolean, pixel: (i: number, x: number, y: number) => [number, number, number]) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      data.set([...pixel(i, x, y).map((v) => Math.max(0, Math.min(255, v * 255))), 255], i * 4);
    }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  if (colour) map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}

/** Normals from a height field. */
function normals(size: number, height: Float32Array, strength: number) {
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  return texture(size, false, (_, x, y) => {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    return [0.5 + dx / l / 2, 0.5 + dy / l / 2, 0.5 + 1 / l / 2];
  });
}

/** Dark, slightly rough plates with seams, scratches and wet-looking smoother patches. */
export function floorTextures() {
  const size = 512;
  const fine = noise(size, 128, 128, 7);
  const grain = noise(size, 256, 256, 11);
  const blotch = noise(size, 6, 6, 3);
  const streak = noise(size, 96, 5, 19);
  const seam = (x: number, y: number) => {
    const row = Math.floor(y / 128);
    const dx = Math.min((x + row * 97) % 256, 256 - ((x + row * 97) % 256));
    const dy = Math.min(y % 128, 128 - (y % 128));
    return Math.max(0, 1 - Math.min(dx, dy) / 3);
  };
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      height[i] = fine[i] * 0.22 + grain[i] * 0.1 + blotch[i] * 0.3 - seam(x, y) * 1.6;
    }
  return {
    map: texture(size, true, (i, x, y) => {
      const v = 0.2 + 0.16 * blotch[i] + 0.09 * fine[i] + 0.1 * Math.max(0, streak[i] - 0.6) - 0.15 * seam(x, y);
      return [v * 0.92, v * 0.95, v * 1.08];
    }),
    roughnessMap: texture(size, false, (i, x, y) => {
      const v = 0.18 + 0.75 * Math.max(0, blotch[i] - 0.25) + 0.22 * grain[i] + 0.5 * seam(x, y);
      return [v, v, v];
    }),
    normalMap: normals(size, height, 1.4),
  };
}

/** Brushed metal with a row of bolts, for the frame. */
export function metalTextures() {
  const size = 128;
  const brush = noise(size, 64, 4, 23);
  const grain = noise(size, 64, 64, 29);
  const bolt = (x: number, y: number) => Math.max(0, 1 - Math.hypot(x - 64, (y - 64) * 1) / 14);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) height[y * size + x] = brush[y * size + x] * 0.5 + Math.min(1, bolt(x, y) * 3) * 3;
  return {
    map: texture(size, true, (i) => {
      const v = 0.45 + 0.35 * brush[i] + 0.1 * grain[i];
      return [v, v, v * 1.05];
    }),
    roughnessMap: texture(size, false, (i) => {
      const v = 0.2 + 0.35 * brush[i] + 0.2 * grain[i];
      return [v, v, v];
    }),
    normalMap: normals(size, height, 0.8),
  };
}
