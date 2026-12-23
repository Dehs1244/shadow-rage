// Usage: pnpm gen:natives [path/to/types-client]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = path.resolve(process.argv[2] ?? path.join(ROOT, 'node_modules/@ragempcommunity/types-client'));

const OUT = path.join(ROOT, 'packages/client/src/mp/native-db.json');

/**
 * Return kinds: 
 * v= void 
 * n = number 
 * b = boolean 
 * s = string 
 * V = Vector3 
 * a = array
 * 
 * u unknown/any 
 * {k: kind}  = object literal with fields
*/
type Kind = 'v'
  | 'n'
  | 'b'
  | 's'
  | 'V'
  | 'a'
  | 'u'
  | { [k: string]: Kind };

const program = ts.createProgram(
  [path.join(TYPES, 'index.d.ts'), path.join(TYPES, 'game.d.ts')], {
  noEmit: true,
  skipLibCheck: true,
  types: [],
  lib: ['lib.es2020.d.ts'],
});

const checker = program.getTypeChecker();

function globalType(name: string): ts.Type | undefined {
  for (const sf of program.getSourceFiles()) {
    if (!sf.fileName.startsWith(TYPES.replace(/\\/g, '/')))
      continue;

    for (const st of sf.statements) {
      if ((ts.isInterfaceDeclaration(st) || ts.isClassDeclaration(st)) && st.name?.text === name) {
        return checker.getTypeAtLocation(st.name);
      }
    }
  }
  return undefined;
}

function kindOf(t: ts.Type, depth = 0): Kind {
  if (t.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined | ts.TypeFlags.Never))
    return 'v';

  if (t.flags & (ts.TypeFlags.NumberLike | ts.TypeFlags.BigIntLike | ts.TypeFlags.EnumLike))
    return 'n';

  if (t.flags & ts.TypeFlags.BooleanLike)
    return 'b';

  if (t.flags & ts.TypeFlags.StringLike)
    return 's';

  if (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))
    return 'u';

  if (t.isUnion()) {
    const parts = t.types.filter((x) => !(x.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)));
    if (parts.every((x) => x.flags & ts.TypeFlags.BooleanLike))
      return 'b';

    return parts.length ? kindOf(parts[0], depth) : 'v';
  }

  const name = t.getSymbol()?.getName() ?? '';
  if (name === 'Vector3' || name === 'IVector3')
    return 'V';

  if (name === 'Promise')
    return 'u';
  if (checker.isArrayType(t) || checker.isTupleType(t))
    return 'a';

  if (t.flags & ts.TypeFlags.Object && depth < 2) {
    const props = checker.getPropertiesOfType(t);
    if (props.length && props.length <= 16 && !checker.getSignaturesOfType(t, ts.SignatureKind.Call).length) {
      const out: { [k: string]: Kind } = {};
      for (const p of props) {
        out[p.getName()] = kindOf(checker.getTypeOfSymbol(p), depth + 1);
      }

      return out;
    }
  }
  return 'u';
}

function methodsOf(t: ts.Type): Record<string, Kind> {
  const out: Record<string, Kind> = {};
  for (const p of checker.getPropertiesOfType(t)) {
    const sigs = checker.getSignaturesOfType(checker.getTypeOfSymbol(p), ts.SignatureKind.Call);
    if (!sigs.length)
      continue;

    out[p.getName()] = kindOf(checker.getReturnTypeOfSignature(sigs[0]));
  }
  return out;
}

const gameMp = globalType('GameMp');

if (!gameMp)
  throw new Error(`GameMp not found in ${TYPES}`);

const game: Record<string, Record<string, Kind>> = {};
const aliases: Record<string, string> = {};
const seen = new Map<ts.Type, string>();

for (const p of checker.getPropertiesOfType(gameMp)) {
  const t = checker.getTypeOfSymbol(p);
  if (checker.getSignaturesOfType(t, ts.SignatureKind.Call).length) continue; // invoke, joaat, ...
  const first = seen.get(t);
  if (first) {
    aliases[p.getName()] = first;
    continue;
  }

  seen.set(t, p.getName());
  game[p.getName()] = methodsOf(t);
}

const ENTITY_TYPES: Record<string, string> = {
  player: 'PlayerMp',
  ped: 'PedMp',
  vehicle: 'VehicleMp',
  object: 'ObjectMp',
  marker: 'MarkerMp',
  textlabel: 'TextLabelMp',
  checkpoint: 'CheckpointMp',
  colshape: 'ColshapeMp',
  blip: 'BlipMp',
  dummy: 'DummyEntityMp',
  camera: 'CameraMp',
};

const entity: Record<string, Record<string, Kind>> = {};

for (const [type, iface] of Object.entries(ENTITY_TYPES)) {
  const t = globalType(iface) ?? globalType('EntityMp');
  if (t) {
    entity[type] = methodsOf(t);
  }
}

const pkg =
  JSON.parse(fs.readFileSync(path.join(TYPES, 'package.json'), 'utf8'));

const db = {
  source: `${pkg.name}@${pkg.version} (${pkg.license})`,
  game,
  aliases,
  entity
};

fs.writeFileSync(OUT, JSON.stringify(db));

const count = (o: Record<string, Record<string, Kind>>) => 
  Object.values(o).reduce((a, m) => a + Object.keys(m).length, 0);
console.log(`native-db: ${count(game)} game natives in ${Object.keys(game).length} namespaces, ${count(entity)} entity methods -> ${path.relative(ROOT, OUT)}`);
