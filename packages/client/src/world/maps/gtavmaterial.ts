import * as THREE from 'three';
import type { Layer } from './gamemaps';

import vertexPars from './shaders/gtav.pars.vert.glsl?raw';
import vertex from './shaders/gtav.vert.glsl?raw';
import fragmentPars from './shaders/gtav.pars.frag.glsl?raw';
import fragment from './shaders/gtav.frag.glsl?raw';

export function createGtaVMaterial(
  layer: Layer,
  map: THREE.Texture,
  coverage: THREE.DataTexture,
  grid: THREE.Vector4,
) {
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  const material = new THREE.MeshLambertMaterial({
    map,
    side: THREE.DoubleSide,
    alphaTest: layer.kind === 'foliage' ? 0.31 : 0,
  });

  const background = layer.kind === 'background';
  if (background) 
    material.defines = { MAP_BACKGROUND: 1 };

  material.onBeforeCompile = shader => {
    shader.uniforms.atlasSide = { 
      value: layer.side 
    };

    shader.uniforms.atlasPadding = { 
      value: layer.pad / layer.cell 
    };

    if (background) {
      shader.uniforms.coverage = { value: coverage };
      shader.uniforms.grid = { value: grid };
    }
    shader.vertexShader = vertexPars + shader.vertexShader.replace('#include <uv_vertex>', vertex);
    shader.fragmentShader = fragmentPars + shader.fragmentShader.replace('#include <map_fragment>', fragment);
  };
  return material;
}
