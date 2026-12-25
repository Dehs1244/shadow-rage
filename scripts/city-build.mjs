import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { convertDae } from './maps/collada.mjs';

const IMPORTERS = { '.dae': convertDae };

const LAYER_DEFAULTS = {
  detail: {
    radius: 335,
    cell: 120
  },
  foliage: {
    radius: 185,
    cell: 256
  },
  background: {
    radius: 1650,
    cell: 240,
    size: 512
  },
};

const { values } = parseArgs({
  options: {
    config: { 
      type: 'string', 
      default: 'maps/gta-v.json' 
    },
    source: { 
      type: 'string' 
    },
    out: { 
      type: 'string', 
      default: 'assets/build/city' 
    },
    layer: { 
      type: 'string' 
    },
  },
});

await buildMap(values);

async function buildMap({ config, source, out, layer }) {
  const profile = readProfile(config);
  const sourceDir = source ?? path.resolve(path.dirname(config), profile.source ?? '.');
  const layers = selectLayers(profile.layers, layer);
  const revision = randomUUID();
  const buildDir = path.join(out, revision);

  const manifest = {
    version: 1,
    revision,
    title: profile.title,
    origin: profile.origin,
    note: profile.note,
    size: profile.size,
    destinations: layer ? {} : profile.destinations,
    layers: [],
  };

  fs.mkdirSync(buildDir, { recursive: true });

  for (const layerConfig of layers) {
    const settings = resolveLayer(layerConfig, profile.size);
    const result = await buildLayer(settings, sourceDir, buildDir);
    manifest.layers.push(result);
  }

  publishManifest(manifest, buildDir, out);
  console.log('Active map:', manifest.title, revision);
}

function readProfile(file) {
  const json = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const profile = {
    origin: [0, 0, 0],
    destinations: {},
    note: '',
    size: 128,
    ...JSON.parse(json),
  };

  if (!profile.title) throw new Error('Missing map title');
  if (!isVector(profile.origin)) throw new Error('Invalid map origin');
  if (!Number.isInteger(profile.size) || profile.size < 1) throw new Error('Invalid map chunk size');

  for (const [name, position] of Object.entries(profile.destinations)) {
    if (!isVector(position)) throw new Error(`Invalid destination: ${name}`);
  }

  return profile;
}

function isVector(value) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

function selectLayers(layers, name) {
  if (!Array.isArray(layers) || !layers.length) throw new Error('Map has no layers');

  const selected = name ? layers.filter(layer => layer.name === name) : layers;
  if (!selected.length) throw new Error(`Unknown layer: ${name}`);

  const names = new Set(selected.map(layer => layer.name));
  if (names.size !== selected.length) throw new Error('Duplicate layer names');

  return selected;
}

function resolveLayer(layer, mapSize) {
  const { name, file, kind = 'detail', scale = [1, 1, 1], offset = [0, 0, 0] } = layer;

  if (typeof name !== 'string' || !/^[a-z][a-z0-9_-]*$/.test(name)) {
    throw new Error(`Invalid layer name: ${name}`);
  }
  if (!Object.hasOwn(LAYER_DEFAULTS, kind))
    throw new Error(`Unknown layer kind for ${name}: ${kind}`);
  if (!isVector(scale) || !isVector(offset))
    throw new Error(`Invalid scale or offset for ${name}`);

  const defaults = LAYER_DEFAULTS[kind];
  const { radius = defaults.radius, cell = defaults.cell } = layer;
  const size = kind === 'background' ? (layer.size ?? defaults.size) : mapSize;

  if (!Number.isInteger(cell) || cell < 12) throw new Error(`Invalid atlas cell size for ${name}`);
  if (!Number.isInteger(size) || size < 1) throw new Error(`Invalid chunk size for ${name}`);

  if (!Number.isFinite(radius) || radius < size * 0.71) {
    throw new Error(`Invalid loading radius for ${name}`);
  }

  return { name, file, kind, scale, offset, radius, cell, size };
}

async function buildLayer(settings, sourceDir, buildDir) {
  const { name, file, kind, radius, size } = settings;
  const extension = path.extname(file).toLowerCase();
  const convert = IMPORTERS[extension];

  if (!convert)
    throw new Error(`Unsupported model: ${file}`);

  const input = path.resolve(sourceDir, file);
  const outputPrefix = path.join(buildDir, name);
  const data = await convert(input, outputPrefix, settings);

  return { name, kind, radius, size, ...data };
}

function publishManifest(manifest, buildDir, out) {
  const tempFile = path.join(buildDir, 'manifest.tmp');

  fs.writeFileSync(tempFile, JSON.stringify(manifest));
  fs.renameSync(tempFile, path.join(out, 'manifest.json'));
}
