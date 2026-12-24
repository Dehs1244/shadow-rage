import type { ColshapeShape } from './geometry';

import { Vec3 } from './vector3';

export type EntityType =
  | 'player'
  | 'vehicle'
  | 'object'
  | 'marker'
  | 'blip'
  | 'textlabel'
  | 'checkpoint'
  | 'colshape'
  | 'ped'
  | 'dummy';

export interface EntitySnapshot {
  type: EntityType;
  id: number;
  data: Record<string, unknown>;
  vars: Record<string, unknown>;
  streamed?: boolean;
}

export interface DebugColshape {
  id: number;
  dimension: number;
  shape: ColshapeShape;
}

export interface WorldState {
  hour: number;
  minute: number;
  second: number;
  weather: string;
}

export type C2S =
  | { t: 'hello'; name: string; serial?: string; ip?: string; rgscId?: string }
  | { t: 'ready' }
  | { t: 'remote'; name: string; args: unknown[] }
  | { t: 'proc'; id: number; name: string; args: unknown[] }
  | { t: 'cprocResult'; id: number; ok: boolean; value?: unknown; error?: string }
  /** `vel` / `vehVel`: velocity in m/s measured by the client (RAGE syncs it from the driver/ped owner). */
  | { t: 'sync'; pos: Vec3; heading: number; vel?: Vec3; vehPos?: Vec3; vehHeading?: number; vehVel?: Vec3 }
  | { t: 'chat'; text: string }
  | { t: 'command'; text: string }
  | { t: 'enterVehicle'; id: number; seat: number }
  | { t: 'exitVehicle' }
  | { t: 'death'; reason: number; killerId: number | null };

export type S2C =
  | {
      t: 'welcome';
      id: number;
      name: string;
      files: string[];
      self: Record<string, unknown>;
      vars: Record<string, unknown>;
      ownVars: Record<string, unknown>;
      world: WorldState;
      serverName: string;
    }
  | { t: 'event'; name: string; args: unknown[] }
  | { t: 'procResult'; id: number; ok: boolean; value?: unknown; error?: string }
  | { t: 'cproc'; id: number; name: string; args: unknown[] }
  | { t: 'create'; ent: EntitySnapshot }
  | { t: 'update'; type: EntityType; id: number; data: Record<string, unknown> }
  | { t: 'destroy'; type: EntityType; id: number; reason: 'destroyed' | 'streamOut' | 'quit' }
  | { t: 'stream'; type: EntityType; id: number; streamed: boolean }
  | { t: 'var'; type: EntityType; id: number; key: string; value: unknown; own?: boolean }
  | { t: 'self'; data: Record<string, unknown> }
  | { t: 'teleport'; pos: Vec3; heading?: number }
  | { t: 'spawned'; pos: Vec3; heading: number }
  | { t: 'vehicleSeat'; vehicleId: number | null; seat: number }
  | { t: 'chat'; text: string }
  | { t: 'notify'; text: string }
  | { t: 'kick'; reason: string }
  | { t: 'debugColshapes'; shapes: DebugColshape[] }
  | { t: 'world'; world: WorldState }
  | { t: 'devlog'; level: 'info' | 'warn' | 'error'; text: string }
  | { t: 'reload' };

export const GLOBAL_DIMENSION = 4294967295;

export const WS_PATH = '/__shadowrage/ws';
export const PACKAGE_PATH = '/package/';
