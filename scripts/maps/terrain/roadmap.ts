import path from 'node:path';
import sharp from 'sharp';
import { ASSETS, BUILD_DIR, type MapConfig, type WaterSampler } from './config.ts';

const PIN_MARGIN = 6;
const MAX_FILL_PASSES = 400;
const TEXTURE_FILE = 'map.webp';

export type RoadTexture = Pick<MapConfig['roadmap'], 'file' | 'x0' | 'y0' | 'metresPerPixel'> & {
  width: number;
  height: number;
};

export async function buildRoadmap(config: MapConfig['roadmap']) {
  const { data, info } = await sharp(path.join(ASSETS, config.file))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const mask = markPins(data, width, height);
  const pinPixels = mask.reduce((sum, value) => sum + value, 0);

  if (config.watermark) {
    const [left, top, boxWidth, boxHeight] = config.watermark;
    const right = Math.min(width, left + boxWidth);
    const bottom = Math.min(height, top + boxHeight);
    for (let y = Math.max(0, top); y < bottom; y++) {
      mask.fill(1, y * width + Math.max(0, left), y * width + right);
    }
  }

  fillMaskedPixels(data, mask, width, height);
  console.log(`Road map ${width}x${height}: repainted ${pinPixels} pin pixels`);

  const texture: RoadTexture = {
    file: TEXTURE_FILE,
    width: config.textureWidth,
    height: Math.round((height / width) * config.textureWidth),
    x0: config.x0,
    y0: config.y0,
    metresPerPixel: (config.metresPerPixel * width) / config.textureWidth,
  };

  await sharp(data, { raw: { width, height, channels: 3 } })
    .resize(texture.width, texture.height)
    .webp({ quality: 88 })
    .toFile(path.join(BUILD_DIR, TEXTURE_FILE));

  const isWater: WaterSampler = (x, y) => {
    const column = Math.round((x - config.x0) / config.metresPerPixel);
    const row = Math.round((config.y0 - y) / config.metresPerPixel);
    if (column < 0 || row < 0 || column >= width || row >= height) return true;

    const pixel = (row * width + column) * 3;
    const red = data[pixel];
    const blue = data[pixel + 2];
    return blue - red >= 12 && red < 230;
  };

  return { texture, isWater };
}

function markPins(rgb: Buffer, width: number, height: number) {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    const red = rgb[i * 3];
    const green = rgb[i * 3 + 1];
    const blue = rgb[i * 3 + 2];
    if (red > 140 && red - green > 60 && red - blue > 60) mask[i] = 1;
  }

  for (let pass = 0; pass < PIN_MARGIN; pass++) {
    const previous = mask.slice();
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (previous[i - 1] || previous[i + 1] || previous[i - width] || previous[i + width]) {
          mask[i] = 1;
        }
      }
    }
  }
  return mask;
}

function fillMaskedPixels(rgb: Buffer, mask: Uint8Array, width: number, height: number) {
  const offsets = [-1, 1, -width, width, -width - 1, -width + 1, width - 1, width + 1];
  let pending: number[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (mask[i]) pending.push(i);
    }
  }

  for (let pass = 0; pass < MAX_FILL_PASSES && pending.length; pass++) {
    const filled: number[] = [];
    const remaining: number[] = [];
    for (const i of pending) {
      let red = 0, green = 0, blue = 0, count = 0;
      for (const offset of offsets) {
        const neighbour = i + offset;
        if (mask[neighbour]) 
          continue;

        red += rgb[neighbour * 3];
        green += rgb[neighbour * 3 + 1];
        blue += rgb[neighbour * 3 + 2];

        count++;
      }

      if (count < 2) {
        remaining.push(i);
        continue;
      }

      rgb[i * 3] = red / count;
      rgb[i * 3 + 1] = green / count;
      rgb[i * 3 + 2] = blue / count;
      filled.push(i);
    }

    if (!filled.length) 
      break;
    for (const i of filled) {
      mask[i] = 0;
    }

    pending = remaining;
  }
}
