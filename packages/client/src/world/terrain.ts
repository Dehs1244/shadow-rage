import * as THREE from 'three';

import type { GameMap } from './maps/gamemaps';
import { loadImage } from '../utils/htmlutils';

const BASE = '/__shadowrage/map/';
const MESH_STEP = 20;

interface TerrainMeta {
  version: number;
  minX: number;
  maxY: number;
  cell: number;
  cols: number;
  rows: number;
  texture: { 
    file: string; 
    width: number; 
    height: number; 
    x0: number; 
    y0: number; 
    metresPerPixel: number 
  };
}

export class Terrain implements GameMap {
  readonly group = new THREE.Group();
  mapImage: HTMLImageElement | null = null;

  private constructor(
    readonly meta: TerrainMeta,
    private heights: Float32Array,
    private water: Uint8Array,
  ) {}

  static async load(): Promise<Terrain | null> {
    let meta: TerrainMeta;
    try {
      const res = 
      await fetch(`${BASE}terrain.json`, { cache: 'no-store' });

      if (!res.ok) 
        return null;

      meta = await res.json();
    } catch {
      return null;
    }

    const [h, w] = await Promise.all([
      fetch(`${BASE}terrain.f32`).then((r) => r.arrayBuffer()),
      fetch(`${BASE}water.u8`).then((r) => r.arrayBuffer()),
    ]);

    const t = new Terrain(meta, new Float32Array(h), new Uint8Array(w));
    await t._build();

    return t;
  }

  heightAt(x: number, y: number): number {
    const { minX, maxY, cell, cols, rows } = this.meta;
    const c = (x - minX) / cell;
    const r = (maxY - y) / cell;

    if (c < 0 || r < 0 || c >= cols - 1 || r >= rows - 1) 
      return 0;

    const c0 = Math.floor(c), r0 = Math.floor(r), fc = c - c0, fr = r - r0;
    const hh = (a: number, b: number) => this.heights[b * cols + a];

    return (
      (hh(c0, r0) * (1 - fc) + hh(c0 + 1, r0) * fc) * (1 - fr) + (hh(c0, r0 + 1) * (1 - fc) + hh(c0 + 1, r0 + 1) * fc) * fr
    );
  }

  ground(x: number, y: number): number {
    return this.surfaceAt(x, y);
  }

  surfaceAt(x: number, y: number): number {
    return this.waterKind(x, y) === 1 ? 0 : this.heightAt(x, y);
  }

  waterKind(x: number, y: number): number {
    const { minX, maxY, cell, cols, rows } = this.meta;
    const c = Math.round((x - minX) / cell);
    const r = Math.round((maxY - y) / cell);
    if (c < 0 || r < 0 || c >= cols || r >= rows) 
      return 1;

    return this.water[r * cols + c];
  }

  private async _build(): Promise<void> {
    const { minX, maxY, cell, cols, rows, texture } = this.meta;

    const step = Math.max(1, Math.round(MESH_STEP / cell));
    const nx = Math.floor((cols - 1) / step) + 1;
    const ny = Math.floor((rows - 1) / step) + 1;

    const positions = new Float32Array(nx * ny * 3);
    const uvs = new Float32Array(nx * ny * 2);
    const texW = texture.width * texture.metresPerPixel;
    const texH = texture.height * texture.metresPerPixel;

    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const x = minX + i * step * cell;
        const y = maxY - j * step * cell;
        positions[k * 3] = x;
        positions[k * 3 + 1] = y;
        positions[k * 3 + 2] = this.heights[j * step * cols + i * step];
        uvs[k * 2] = (x - texture.x0) / texW;
        uvs[k * 2 + 1] = 1 - (texture.y0 - y) / texH;
      }
    }

    const index: number[] = [];
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        index.push(a, c, b, b, c, d);
      }

    const geo = new THREE.BufferGeometry();

    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();

    const img = await loadImage(`${BASE}${texture.file}`);

    this.mapImage = img;
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex }));
    mesh.receiveShadow = true;

    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(40000, 40000),
      new THREE.MeshLambertMaterial({ color: 0x2f5c78, transparent: true, opacity: 0.82 }),
    );
    sea.position.set(0, 2000, 0);

    this.group.add(mesh, sea);
  }
}
