import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ASSETS = fileURLToPath(new URL('../../../assets/', import.meta.url));

export const CALIBRATION_DIR = path.join(ASSETS, 'calibration');
export const BUILD_DIR = path.join(ASSETS, 'build');

const CONFIG_FILE = path.join(ASSETS, 'map.config.json');

export type Point = [x: number, y: number, z: number];
export type HeightCurve = [gray: number, metres: number][];
export type GraySampler = (x: number, y: number) => number;
export type WaterSampler = (x: number, y: number) => boolean;

export interface MapConfig {
  heightmap: {
    file: string;
    x0: number;
    y0: number;
    metresPerPixel: number;
    curve: 'auto' | HeightCurve;
    fallbackCurve: HeightCurve;
  };
  roadmap: {
    file: string;
    x0: number;
    y0: number;
    metresPerPixel: number;
    textureWidth: number;
    watermark?: [number, number, number, number];
  };
  
  terrain: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    cell: number;
    seaDepth: number;
  };
  
  calibration: { 
    radius: number; 
    defaultOffset: number 
  };
}

const DEFAULT_CONFIG: MapConfig = {
  heightmap: {
    file: 'heightmap.png',
    x0: -5589.4,
    y0: 7558.75,
    metresPerPixel: 21.247,
    curve: 'auto',
    fallbackCurve: [
      [0, -4],
      [14, 0],
      [24, 20],
      [32, 33],
      [40, 66],
      [48, 106],
      [56, 152],
      [248, 798],
      [255, 820],
    ],
  },

  roadmap: {
    file: 'black_white.jpg',
    x0: -4653.9,
    y0: 8827.3,
    metresPerPixel: 1.2625,
    textureWidth: 4096,
    watermark: [3945, 3750, 710, 195],
  },

  terrain: {
    minX: -4300, 
    maxX: 4900, 
    minY: -4300, 
    maxY: 8400, 
    cell: 10, 
    seaDepth: -3 

  },
  calibration: { 
    radius: 300, 
    defaultOffset: 1 
  },
};

export function loadConfig(): MapConfig {
  if (!fs.existsSync(CONFIG_FILE)) {
    fs.mkdirSync(ASSETS, { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(DEFAULT_CONFIG, null, 2));
    
    console.log('Wrote default assets/map.config.json');
    return DEFAULT_CONFIG;
  }

  const json = fs.readFileSync(CONFIG_FILE, 'utf8').replace(/^\uFEFF/, '');
  return { ...DEFAULT_CONFIG, ...JSON.parse(json) };
}
