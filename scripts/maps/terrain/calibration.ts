import fs from 'node:fs';
import path from 'node:path';

import { CALIBRATION_DIR, type Point } from './config.ts';
import { MIN_LAND_HEIGHT, type TerrainGrid } from './grid.ts';
import { interpolate } from './heightmap.ts';

const NEIGHBOUR_RADIUS = 120;
const HEIGHT_TOLERANCE = 8;
const SOFTENING_METRES = 30;

export function loadCalibration(defaultOffset: number) {
  const points: Point[] = [];
  const anchors: Point[] = [];

  if (!fs.existsSync(CALIBRATION_DIR)) 
    return { points, anchors };

  for (const file of fs.readdirSync(CALIBRATION_DIR)) {
    if (!/\.(txt|json)$/i.test(file)) 
      continue;

    const text = fs.readFileSync(path.join(CALIBRATION_DIR, file), 'utf8');
    let offset = defaultOffset;
    let anchor = false;

    for (const line of text.split(/\r?\n/)) {
      const entry = line.trim();
      const directive = /^#\s*offset\s+(-?[\d.]+)/i.exec(entry);

      if (directive) {
        offset = Number(directive[1]);
        continue;
      }

      if (/^#\s*anchor\b/i.test(entry)) {
        anchor = true;
        continue;
      }

      if (!entry.startsWith('[')) 
        continue;

      try {
        const [x, y, z] = JSON.parse(entry);
        if (![x, y, z].every(Number.isFinite)) 
          continue;

        const point: Point = [x, y, z - offset];
        points.push(point);
        if (anchor) 
          anchors.push(point);
      } catch {
      }
    }
  }
  return { points, anchors };
}

function indexPoints(points: Point[], radius: number) {
  const buckets = new Map<string, Point[]>();

  for (const point of points) {
    const key = `${Math.floor(point[0] / radius)},${Math.floor(point[1] / radius)}`;
    const bucket = buckets.get(key) ?? [];
    bucket.push(point);
    buckets.set(key, bucket);
  }

  return function visitNearby(x: number, y: number, visit: (value: number, distanceSquared: number) => void) {
    const col = Math.floor(x / radius);
    const row = Math.floor(y / radius);

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {

        const bucket = buckets.get(`${col + dx},${row + dy}`);
        if (!bucket) 
          continue;

        for (const [px, py, value] of bucket) {
          const distanceSquared = (px - x) ** 2 + (py - y) ** 2;
          if (distanceSquared <= radius * radius) visit(value, distanceSquared);
        }
      }
      
    }
  };

}

function filterGroundPoints(points: Point[]) {
  const visitNearby = indexPoints(points, NEIGHBOUR_RADIUS);

  return points.filter(([x, y, z]) => {
    const heights: number[] = [];
    visitNearby(x, y, height => heights.push(height));
    if (heights.length < 4) return true;
    heights.sort((a, b) => a - b);
    return Math.abs(z - heights[Math.floor(heights.length / 2)]) <= HEIGHT_TOLERANCE;
  });
}

export function calibrateGrid(grid: TerrainGrid, points: Point[], radius: number) {
  if (!points.length) {
    console.log('No calibration points. Using the heightmap only.');
    return;
  }

  const ground = filterGroundPoints(points);
  const residuals = measureErrors(grid, ground);
  console.log(`Calibration: dropped ${points.length - ground.length} of ${points.length} off-ground points`);
  if (!residuals.length) return;

  applyCorrection(grid, residuals, radius);
  const before = medianError(residuals);
  const after = medianError(measureErrors(grid, ground));
  console.log(`Calibration: ${residuals.length} points, median error ${before} m before, ${after} m after correction`);
}


function measureErrors(grid: TerrainGrid, points: Point[]) {
  const errors: Point[] = [];
  for (const [x, y, z] of points) {
    const col = (x - grid.minX) / grid.cell;
    const row = (grid.maxY - y) / grid.cell;
    if (col < 0 || row < 0 || col >= grid.cols - 1 || row >= grid.rows - 1) continue;

    const error = z - interpolate(grid.heights, grid.cols, col, row);
    if (Number.isFinite(error)) errors.push([x, y, error]);
  }
  return errors;
}

function medianError(errors: Point[]) {
  const values = errors.map(([, , error]) => Math.abs(error)).sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)].toFixed(1);
}

function applyCorrection(grid: TerrainGrid, errors: Point[], radius: number) {
  const { minX, maxY, cols, rows, cell, water, heights } = grid;
  const visitNearby = indexPoints(errors, radius);

  for (let row = 0; row < rows; row++) {
    const y = maxY - row * cell;
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      if (water[i]) continue;

      let totalWeight = 0;
      let weightedError = 0;
      let nearest = Infinity;
      visitNearby(minX + col * cell, y, (error, distanceSquared) => {
        const weight = 1 / (distanceSquared + SOFTENING_METRES ** 2);
        totalWeight += weight;
        weightedError += weight * error;
        nearest = Math.min(nearest, distanceSquared);
      });

      if (!totalWeight) continue;
      const fade = Math.max(0, 1 - Math.sqrt(nearest) / radius);
      heights[i] += (weightedError / totalWeight) * fade;
      heights[i] = Math.max(MIN_LAND_HEIGHT, heights[i]);
    }
  }
}
