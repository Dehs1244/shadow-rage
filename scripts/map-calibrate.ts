// Dehs: use pnpm map:calibrate [http://localhost:22080]. or without url to ur active shadow-rage.
import fs from 'node:fs';
import path from 'node:path';
import { CALIBRATION_DIR, type Point } from './maps/terrain/config.ts';

const DEFAULT_HOST = 'http://localhost:22080';
const SOURCES = [
  { key: 'peds', offset: 1 },
  { key: 'vehicles', offset: 0.5 },
] as const;

type Source = typeof SOURCES[number];
type Positions = Partial<Record<Source['key'], Point[]>>;

await calibrate(process.argv[2] ?? DEFAULT_HOST);

async function calibrate(host: string) {
  const positions = await fetchPositions(host);
  fs.mkdirSync(CALIBRATION_DIR, { recursive: true });

  for (const source of SOURCES) {
    writePositions(source, positions[source.key] ?? []);
  }

  console.log('Now run: pnpm map:build');
}

async function fetchPositions(host: string): Promise<Positions> {
  const url = host.replace(/\/$/, '') + '/__shadowrage/positions';
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status} (is Shadow Rage running with your mod?)`);
  }

  return await response.json() as Positions;
}

function writePositions({ key, offset }: Source, points: Point[]) {
  const name = `live-${key}.txt`;
  const header = `# offset ${offset}   (${key} from the running mod: about ${offset} m above the ground)`;
  const lines = [header, ...points.map(point => JSON.stringify(point))];

  fs.writeFileSync(path.join(CALIBRATION_DIR, name), lines.join('\n') + '\n');
  console.log(`${points.length} points -> assets/calibration/${name}`);
}
