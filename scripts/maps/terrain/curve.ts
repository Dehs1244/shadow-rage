import type { GraySampler, HeightCurve, MapConfig, Point, WaterSampler } from './config.ts';

const BAND_WIDTH = 6;
const MIN_SAMPLES = 5;
const ANCHOR_WEIGHT = 200;

interface Sample {
  gray: number;
  height: number;
  weight: number;
}

export function resolveCurve(
  config: MapConfig['heightmap'],
  points: Point[],
  anchors: Point[],
  grayAt: GraySampler,
  isWater: WaterSampler,
): HeightCurve {
  if (config.curve !== 'auto')
    return config.curve;

  const bands = new Map<number, number[]>();
  for (const [x, y, z] of points) {
    if (isWater(x, y))
      continue;
    const gray = grayAt(x, y);

    if (gray < 14)
      continue;

    const band = Math.floor(gray / BAND_WIDTH);
    const heights = bands.get(band) ?? [];

    heights.push(z);
    bands.set(band, heights);
  }

  const samples: Sample[] = [];
  for (const [band, heights] of bands) {
    if (heights.length < MIN_SAMPLES)
      continue;

    heights.sort((a, b) => a - b);

    samples.push({
      gray: (band + 0.5) * BAND_WIDTH,
      height: heights[Math.floor(heights.length / 2)],
      weight: heights.length,
    });
  }

  for (const [x, y, height] of anchors) {
    if (!isWater(x, y))
      samples.push({ gray: grayAt(x, y), height, weight: ANCHOR_WEIGHT });
  }

  if (samples.length < 3)
    return config.fallbackCurve;

  const curve: HeightCurve = [[0, -4], [14, 0]];

  for (const { gray, height } of mergeDescendingBands(samples)) {
    if (gray > 14 && height > curve[curve.length - 1][1]) {
      curve.push([Math.round(gray * 10) / 10, height]);
    }
  }

  extendPeak(curve, config.fallbackCurve);
  return curve;
}

function mergeDescendingBands(samples: Sample[]) {
  const blocks: Sample[] = [];

  for (const sample of samples.sort((a, b) => a.gray - b.gray)) {
    blocks.push(sample);

    while (blocks.length > 1) {
      const right = blocks[blocks.length - 1];
      const left = blocks[blocks.length - 2];
      if (left.height <= right.height) 
        break;

      const weight = left.weight + right.weight;
      blocks.splice(-2, 2, {
        gray: (left.gray * left.weight + right.gray * right.weight) / weight,
        height: (left.height * left.weight + right.height * right.weight) / weight,
        weight,
      });
    }
  }
  return blocks;
}

function extendPeak(curve: HeightCurve, fallback: HeightCurve) {

  const peak = fallback[fallback.length - 2];
  const last = curve[curve.length - 1];

  if (peak && last[0] < peak[0] && last[1] < peak[1]) 
    curve.push(peak);

  const [gray, height] = curve[curve.length - 1];

  if (gray >= 255) 
    return;

  const [previousGray, previousHeight] = curve[curve.length - 2];
  const slope = Math.max(3, (height - previousHeight) / Math.max(1, gray - previousGray));
  curve.push([255, height + slope * (255 - gray)]);
}

export function curveHeight(curve: HeightCurve, gray: number): number {
  if (gray <= curve[0][0]) 
    return curve[0][1];

  for (let i = 1; i < curve.length; i++) {
    const [end, high] = curve[i];
    if (gray > end) 
      continue;
    const [start, low] = curve[i - 1];
    return low + ((gray - start) / (end - start)) * (high - low);
  }
  
  return curve[curve.length - 1][1];
}
