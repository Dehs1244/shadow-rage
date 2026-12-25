import type { GraySampler, HeightCurve, MapConfig, WaterSampler } from './config.ts';
import { curveHeight } from './curve.ts';

export const MIN_LAND_HEIGHT = 0.5;
const OCEAN = 1;
const LAKE = 2;
const LAKE_SHORE_OFFSET = 0.3;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export type TerrainGrid = ReturnType<typeof buildGrid>;

export function buildGrid(
  config: MapConfig['terrain'],
  grayAt: GraySampler,
  isWater: WaterSampler,
  curve: HeightCurve,
) {
  const { minX, maxX, minY, maxY, cell, seaDepth } = config;
  const cols = Math.round((maxX - minX) / cell) + 1;
  const rows = Math.round((maxY - minY) / cell) + 1;
  const heights = new Float32Array(cols * rows);
  const water = new Uint8Array(cols * rows);

  for (let row = 0; row < rows; row++) {
    const y = maxY - row * cell;
    for (let col = 0; col < cols; col++) {
      const x = minX + col * cell;
      const i = row * cols + col;
      const gray = grayAt(x, y);
      const height = curveHeight(curve, gray);

      if (!isWater(x, y)) {
        heights[i] = Math.max(MIN_LAND_HEIGHT, height);
      } else if (gray < 20) {
        water[i] = OCEAN;
        heights[i] = Math.min(seaDepth, height);
      } else {
        water[i] = LAKE;
        heights[i] = height;
      }
    }
  }
  return { minX, maxY, cell, cols, rows, heights, water };
}

export function flattenLakes(grid: TerrainGrid) {
  const seen = new Uint8Array(grid.water.length);

  let count = 0;

  for (let start = 0; start < grid.water.length; start++) {
    if (grid.water[start] !== LAKE || seen[start]) 
      continue;

    const { cells, shore } = collectLake(grid, start, seen);

    if (!shore.length) 
      continue;

    shore.sort((a, b) => a - b);
    const level = shore[Math.floor(shore.length / 2)] - LAKE_SHORE_OFFSET;
    for (const i of cells) {
      grid.heights[i] = level;
    }

    count++;
  }
  return count;
}

function collectLake(grid: TerrainGrid, start: number, seen: Uint8Array) {
  const { water, heights, cols, rows } = grid;
  const cells: number[] = [];
  const shore: number[] = [];
  const stack = [start];
  seen[start] = 1;

  while (stack.length) {
    const i = stack.pop()!;
    cells.push(i);
    const col = i % cols;
    const row = Math.floor(i / cols);

    for (const [dx, dy] of NEIGHBOURS) {
      const x = col + dx;
      const y = row + dy;
      if (x < 0 || y < 0 || x >= cols || y >= rows) 
        continue;

      const neighbour = y * cols + x;
      if (!water[neighbour]) shore.push(heights[neighbour]);
      if (water[neighbour] === LAKE && !seen[neighbour]) {
        seen[neighbour] = 1;
        stack.push(neighbour);
      }
    }
  }
  return { cells, shore };
}
