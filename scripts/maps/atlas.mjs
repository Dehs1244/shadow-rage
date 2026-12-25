import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { decodeDds } from 'ac-dds/decode';

function texture(file) {
  if (!/\.dds$/i.test(file))
    return sharp(file);

  const bytes = fs.readFileSync(file);
  const { width, height, pixels } = decodeDds(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  return sharp(pixels, { raw: { width, height, channels: 4 } });
}

export async function makeAtlasAsync(uris, dir, prefix, { cell }) {
  const files = [null, ...uris];

  const side = Math.ceil(Math.sqrt(files.length)),
    pad = 4;

  const width = side * cell;

  if (width > 8192)
    throw Error('Atlas too large. Reduce cell or split the layer.');

  const pixels = Buffer.alloc(width * width * 4, Buffer.from([153, 153, 153, 255]));

  for (const [i, file] of files.entries()) {
    if (!file)
      continue;

    const src = path.join(dir, path.basename(file));

    if (!fs.existsSync(src))
      throw Error('Missing local texture: ' + src);

    const rgba = await texture(src).resize(cell - 2 * pad, cell - 2 * pad, { fit: 'fill' })
      .extend({ top: pad, bottom: pad, left: pad, right: pad, extendWith: 'copy' })
      .toColourspace('srgb').ensureAlpha().raw().toBuffer();

    const start = (Math.floor(i / side) * width + i % side) * cell;
    for (let row = 0; row < cell; row++) {
      rgba.copy(pixels, (start + row * width) * 4, row * cell * 4, (row + 1) * cell * 4);
    }
  }

  await sharp(pixels, { raw: { width, height: width, channels: 4 } }).webp({ quality: 88 }).toFile(prefix + '.webp');
  
  return { side, cell, pad };
}
