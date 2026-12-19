import type { Vec3Like } from './vector3';

export type V3 = [number, number, number];
export type V2 = [number, number];


export type ColshapeShape =
  | { kind: 'sphere'; center: V3; radius: number }
  | { kind: 'circle'; center: V2; radius: number }
  | { kind: 'tube'; center: V3; radius: number; height: number }
  | { kind: 'rectangle'; center: V2; width: number; height: number }
  | { kind: 'cuboid'; center: V3; width: number; depth: number; height: number };

export function isPointInShape(s: ColshapeShape, p: Vec3Like): boolean {
  switch (s.kind) {
    case 'sphere': {
      const dx = p.x - s.center[0];
      const dy = p.y - s.center[1];
      const dz = p.z - s.center[2];

      return dx * dx + dy * dy + dz * dz <= s.radius * s.radius;
    }
    case 'circle': {
      const dx = p.x - s.center[0];
      const dy = p.y - s.center[1];

      return dx * dx + dy * dy <= s.radius * s.radius;
    }
    case 'tube': {
      const dx = p.x - s.center[0];
      const dy = p.y - s.center[1];
      
      return (
        dx * dx + dy * dy <= s.radius * s.radius &&
        p.z >= s.center[2] &&
        p.z <= s.center[2] + s.height
      );
    }
    case 'rectangle':
      return (
        Math.abs(p.x - s.center[0]) <= s.width / 2 && Math.abs(p.y - s.center[1]) <= s.height / 2
      );
    case 'cuboid':
      return (
        Math.abs(p.x - s.center[0]) <= s.width / 2 &&
        Math.abs(p.y - s.center[1]) <= s.depth / 2 &&
        Math.abs(p.z - s.center[2]) <= s.height / 2
      );
  }
}

/** A representative point of the shape (used as the colshape's `position`). */
export function shapeCenter(s: ColshapeShape): V3 {
  if (s.kind === 'circle' || s.kind === 'rectangle') return [s.center[0], s.center[1], 0];
  return [s.center[0], s.center[1], s.center[2]];
}
