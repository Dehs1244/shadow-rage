import path from 'node:path';
import sharp from 'sharp';
import { ASSETS, type GraySampler, type MapConfig } from './config.ts';

export async function loadHeightmap(config: MapConfig['heightmap']): Promise<GraySampler> {
  const { data, info } = await sharp(path.join(ASSETS, config.file))
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const median = filter5x5(data, width, height, values => values.sort((a, b) => a - b)[12]);
  const eroded = filter5x5(median, width, height, values => Math.min(...values));
  const pixels = filter5x5(eroded, width, height, values => Math.max(...values));

  return (x, y) => {
    const column = (x - config.x0) / config.metresPerPixel;
    const row = (config.y0 - y) / config.metresPerPixel;
    return interpolate(pixels, width, clamp(column, width - 1.001), clamp(row, height - 1.001));
  };
}

// Dehs: [TODO] to math.ts.
function clamp(value: number, max: number) {
  return Math.max(0, Math.min(max, value));
}

function filter5x5(
  pixels: Uint8Array,
  width: number,
  height: number,
  evaluate: (values: number[]) => number,
) {
  const output = new Uint8Array(width * height);
  const values: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {

      values.length = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const row = clamp(y + dy, height - 1);
        for (let dx = -2; dx <= 2; dx++) {
          const column = clamp(x + dx, width - 1);
          values.push(pixels[row * width + column]);
        }
      }

      output[y * width + x] = evaluate(values);
    }
  }
  return output;
}

// Dehs: [TODO] that to math.ts.
export function interpolate(data: Uint8Array | Float32Array, width: number, x: number, y: number) {
  const left = Math.floor(x);
  const top = Math.floor(y);

  const dx = x - left;
  const dy = y - top;

  const i = top * width + left;
  const north = data[i] * (1 - dx) + data[i + 1] * dx;
  const south = data[i + width] * (1 - dx) + data[i + width + 1] * dx;

  return north * (1 - dy) + south * dy;
}
