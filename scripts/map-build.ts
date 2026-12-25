// Dehs: pnpm map:build generates the optional local terrain and minimap.
import fs from 'node:fs';
import path from 'node:path';

import { BUILD_DIR, loadConfig } from './maps/terrain/config.ts';
import { buildRoadmap, type RoadTexture } from './maps/terrain/roadmap.ts';
import { loadHeightmap } from './maps/terrain/heightmap.ts';
import { calibrateGrid, loadCalibration } from './maps/terrain/calibration.ts';
import { resolveCurve } from './maps/terrain/curve.ts';
import { buildGrid, flattenLakes, type TerrainGrid } from './maps/terrain/grid.ts';

await buildMap();

// =============.

async function buildMap() {
  const started = Date.now();
  const config = loadConfig();
  fs.mkdirSync(BUILD_DIR, { recursive: true });

  const { texture, isWater } = await buildRoadmap(config.roadmap);
  const grayAt = await loadHeightmap(config.heightmap);
  const { points, anchors } = loadCalibration(config.calibration.defaultOffset);
  const curve = resolveCurve(config.heightmap, points, anchors, grayAt, isWater);
  console.log('Height curve (gray -> m):', curve.map(([gray, z]) => `${gray}:${Math.round(z)}`).join(' '));

  const grid = buildGrid(config.terrain, grayAt, isWater, curve);
  calibrateGrid(grid, points, config.calibration.radius);

  const lakes = flattenLakes(grid);
  console.log(`Lakes: ${lakes} flattened to their shore level`);
  writeTerrain(grid, texture);

  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`Terrain ${grid.cols}x${grid.rows} @ ${grid.cell} m, texture ${texture.width}x${texture.height} -> assets/build (${elapsed} s)`);
}

function writeTerrain(grid: TerrainGrid, texture: RoadTexture) {
  const { heights, water, ...dimensions } = grid;
  const metadata = { version: 1, ...dimensions, texture, builtAt: new Date().toISOString() };

  fs.writeFileSync(path.join(BUILD_DIR, 'terrain.f32'), heights);
  fs.writeFileSync(path.join(BUILD_DIR, 'water.u8'), water);
  fs.writeFileSync(path.join(BUILD_DIR, 'terrain.json'), JSON.stringify(metadata, null, 1));
}
