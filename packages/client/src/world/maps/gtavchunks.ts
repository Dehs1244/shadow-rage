import * as THREE from 'three';
import type { Chunk, Layer } from './gamemaps';

const UNLOAD_MARGIN = 64;
const FLOATS_PER_VERTEX = 6;
const BYTES_PER_TRIANGLE = 3 * FLOATS_PER_VERTEX * Float32Array.BYTES_PER_ELEMENT;

export function planChunks(layers: Layer[], loaded: ReadonlyMap<string, unknown>, x: number, y: number) {
  const queue: Chunk[] = [];
  const wanted = new Set<string>();
  const activeLayers = new Set<string>();

  for (const layer of layers) {
    for (const tile of layer.tiles) {
      const id = layer.name + '_' + tile.key;
      const centerX = (tile.x + 0.5) * layer.size;
      const centerY = (tile.y + 0.5) * layer.size;
      const distance = Math.hypot(centerX - x, centerY - y);

      const resident = loaded.has(id);
      const radius = layer.radius + (resident ? UNLOAD_MARGIN : 0);
      if (distance > radius) continue;

      wanted.add(id);
      activeLayers.add(layer.name);
      if (!resident) queue.push({ ...tile, layer, id, distance });
    }
  }

  queue.sort((a, b) => a.distance - b.distance);
  return { queue, wanted, activeLayers };
}

export async function fetchChunkAsync(url: string, chunk: Chunk, signal: AbortSignal) {
  const response = await fetch(url + chunk.id + '.bin', { signal });
  if (!response.ok) 
    throw Error('Missing chunk ' + chunk.id);

  const data = await response.arrayBuffer();
  if (data.byteLength !== chunk.count * BYTES_PER_TRIANGLE) 
    throw Error('Invalid chunk ' + chunk.id);
  return data;
}

export function createChunkGeometry(data: ArrayBuffer) {
  const buffer = new THREE.InterleavedBuffer(new Float32Array(data), FLOATS_PER_VERTEX);
  const geometry = new THREE.BufferGeometry();

  geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
  geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(buffer, 2, 3));
  geometry.setAttribute('tileId', new THREE.InterleavedBufferAttribute(buffer, 1, 5));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  
  return geometry;
}
