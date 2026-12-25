import fs from 'node:fs';
import path from 'node:path';

import { convert } from 'libassimp';
import { NodeIO, Logger, Verbosity, Primitive } from '@gltf-transform/core';
import { mat4, vec3 } from 'gl-matrix';
import { makeAtlasAsync } from './atlas.mjs';
import { Chunks } from './chunks.mjs';

const io = new NodeIO().setLogger(new Logger(Verbosity.ERROR));

export async function convertDae(file, prefix, layer) {
  const { files } = await convert({ name: path.basename(file), bytes: fs.readFileSync(file) }, { to: 'gltf' });

  const json = JSON.parse(new TextDecoder().decode(files.find(f => f.name.endsWith('.gltf')).bytes));

  const resources = Object.fromEntries(files.map(f => [f.name, f.bytes]));

  const root = (await io.readJSON({ json, resources })).getRoot();
  const textures = root.listTextures();
  const atlas = await makeAtlasAsync(textures.map(t => t.getURI()), path.dirname(file), prefix, layer);
  const chunks = new Chunks(layer.size);

  const transform = mat4.fromTranslation(mat4.create(), layer.offset);
  mat4.scale(transform, transform, layer.scale);
  mat4.rotateX(transform, transform, Math.PI / 2);

  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) 
      continue;

    const world = mat4.multiply(mat4.create(), transform, node.getWorldMatrix());
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== Primitive.Mode.TRIANGLES) 
        continue;

      const pos = prim.getAttribute('POSITION').getArray().slice();

      vec3.forEach(pos, 3, 0, 0, vec3.transformMat4, world);
      const uv = prim.getAttribute('TEXCOORD_0')?.getArray();
      const texture = prim.getMaterial()?.getBaseColorTexture();
      chunks.push(pos, uv, textures.indexOf(texture) + 1, prim.getIndices().getArray());
    }
  }

  if (!chunks.total) 
    throw Error('No triangles: ' + file);

  const tiles = chunks.write(prefix);
  console.log(layer.name, chunks.total, 'triangles,', tiles.length, 'chunks');
  
  return { ...atlas, tiles };
}
