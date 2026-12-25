import fs from 'node:fs';

export class Chunks {
  tiles = new Map();
  total = 0;

  constructor(size) {
    this.size = size;
  }

  push(pos, uv, mat, idx) {
    for (let j = 0; j < idx.length; j += 3) {

      const a = idx[j] * 3, b = idx[j + 1] * 3, c = idx[j + 2] * 3;

      const x = Math.floor((pos[a] + pos[b] + pos[c]) / (3 * this.size));
      const y = Math.floor((pos[a + 1] + pos[b + 1] + pos[c + 1]) / (3 * this.size));

      const key = x + '_' + y;

      let tile = this.tiles.get(key);
      if (!tile) 
        this.tiles.set(key, tile = { key, x, y, parts: [], count: 0 });

      if (tile.count % 4096 === 0) 
        tile.parts.push(new Float32Array(4096 * 18));

      const part = tile.parts.at(-1);
      let offset = (tile.count++ % 4096) * 18;

      for (let k = j; k < j + 3; k++) {
        const p = idx[k] * 3, t = idx[k] * 2;

        if (p + 2 >= pos.length || (uv && t + 1 >= uv.length)) 
          throw Error('Invalid triangle index');

        part[offset++] = pos[p]; part[offset++] = pos[p + 1]; part[offset++] = pos[p + 2];
        part[offset++] = uv ? uv[t] : 0; part[offset++] = uv ? 1 - uv[t + 1] : 0; part[offset++] = mat;
      }
      
      this.total++;
    }
  }

  write(prefix) {
    const tiles = [];

    for (const { key, x, y, count, parts } of this.tiles.values()) {
      const data = Buffer.concat(parts.map(p => Buffer.from(p.buffer)), count * 72);

      fs.writeFileSync(prefix + '_' + key + '.bin', data);
      tiles.push({ key, x, y, count });

    }
    return tiles;
  }
}
