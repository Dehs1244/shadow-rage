/** ITS FOR ONLY TESTING. ITS VERY UNSTABLE AND WILL REWORKED IN FUTURE. */

import { Vector3 } from './vector3';

export const ENTITY_TAG: unique symbol = Symbol.for('shadowrage.entity');

export type EntityRef = [type: string, id: number];

type RefOf = (v: any) => EntityRef | null;
type Warn = (msg: string) => void;

export function encodeArgs(args: unknown[], refOf: RefOf, warn: Warn): unknown[] {
  return args.map((a, i) => encodeValue(a, refOf, (m) => warn(`arg #${i}: ${m}`), 0));
}

export function encodeValue(v: any, refOf: RefOf, warn: Warn, depth: number): unknown {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') 
    return v;

  if (typeof v === 'number') {
    if (!Number.isFinite(v)) {
      warn(`non-finite number (${v}) sent`);
    }
    return v;
  }

  if (v === undefined) {
    return null;
  }

  if (typeof v === 'bigint') {
    return Number(v);
  }

  if (typeof v === 'function') {
    warn('functions cannot be sent over the network; sent as null');
    return null;
  }

  if (typeof v === 'symbol') {
    warn('symbols cannot be sent; sent as null');
    return null;
  }

  if (depth > 32) {
    warn('value nested deeper than 32 levels; sent as null');
    return null;
  }

  if (v instanceof Vector3)
    return { $v: [v.x, v.y, v.z] };

  if (v && v[ENTITY_TAG]) {
    const ref = refOf(v);
    if (ref) return { $e: ref };
    warn(`entity ${v.type ?? '?'} cannot be referenced remotely; sent as null`);
    return null;
  }

  if (Array.isArray(v)) 
    return v.map((x) => encodeValue(x, refOf, warn, depth + 1));
  
  if (v instanceof ArrayBuffer) 
    return { $ab: bytesToBase64(new Uint8Array(v)) };
  
  if (ArrayBuffer.isView(v)) 
    return { $ab: bytesToBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };

  if (v instanceof Map || v instanceof Set) {
    warn(`${v instanceof Map ? 'Map' : 'Set'} is not serialisable; it arrives as an empty object`);
    return {};
  }

  if (v instanceof Date) 
    return v.toISOString();

  if (typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v)) { 
      o[k] = encodeValue(v[k], refOf, warn, depth + 1);
    }

    return o;
  }

  return null;
}

export function decodeArgs(args: unknown[], resolve: (type: string, id: number) => unknown): unknown[] {
  return args.map((a) => decodeValue(a, resolve));
}

export function decodeValue(v: any, resolve: (type: string, id: number) => unknown): unknown {
  if (v === null || typeof v !== 'object') 
    return v;

  if (Array.isArray(v)) 
    return v.map((x) => decodeValue(x, resolve));
  
  if (Array.isArray(v.$v) && Object.keys(v).length === 1) 
    return new Vector3(v.$v[0], v.$v[1], v.$v[2]);
  
  if (Array.isArray(v.$e) && Object.keys(v).length === 1) 
    return resolve(v.$e[0], v.$e[1]);
  
  if (typeof v.$ab === 'string' && Object.keys(v).length === 1) 
    return base64ToBytes(v.$ab).buffer;
  
  const o: Record<string, unknown> = {};
  for (const k of Object.keys(v)) { 
    o[k] = decodeValue(v[k], resolve);
  }

  return o;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) { 
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }

  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);

  for (let i = 0; i < bin.length; i++) { 
    out[i] = bin.charCodeAt(i);
  }

  return out;
}
