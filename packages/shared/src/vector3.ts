export type Vec3 = [number, number, number];

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export function vec3LiketoV3(v: Vec3Like | undefined): Vec3 {
  return new Vector3(v ?? { x: 0, y: 0, z: 0 }).toArray();
}

export function distSq(a: Vec3Like, b: Vec3Like): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  
  return dx * dx + dy * dy + dz * dz;
}

// Dehs: [TODO] i think it can be just methods for Vec3Like and Vector3 just reuse this functions.
export class Vector3 {
  x: number;
  y: number;
  z: number;

  constructor(x: number | Vec3Like | ArrayLike<number> = 0, y = 0, z = 0) {
    if (typeof x === 'number') {
      this.x = x;
      this.y = y;
      this.z = z;
    } else if (x && typeof (x as ArrayLike<number>).length === 'number') {
      const a = x as ArrayLike<number>;
      this.x = Number(a[0]) || 0;
      this.y = Number(a[1]) || 0;
      this.z = Number(a[2]) || 0;
    } else if (x && typeof x === 'object') {
      const v = x as Vec3Like;
      this.x = Number(v.x) || 0;
      this.y = Number(v.y) || 0;
      this.z = Number(v.z) || 0;
    } else {
      this.x = 0;
      this.y = 0;
      this.z = 0;
    }
  }

  static from(v: Vec3Like | ArrayLike<number> | number[]): Vector3 {
    return new Vector3(v as Vec3Like);
  }

  add(v: Vec3Like | number): Vector3 {
    return typeof v === 'number'
      ? new Vector3(this.x + v, this.y + v, this.z + v)
      : new Vector3(this.x + v.x, this.y + v.y, this.z + v.z);
  }

  subtract(v: Vec3Like | number): Vector3 {
    return typeof v === 'number'
      ? new Vector3(this.x - v, this.y - v, this.z - v)
      : new Vector3(this.x - v.x, this.y - v.y, this.z - v.z);
  }

  multiply(v: Vec3Like | number): Vector3 {
    return typeof v === 'number'
      ? new Vector3(this.x * v, this.y * v, this.z * v)
      : new Vector3(this.x * v.x, this.y * v.y, this.z * v.z);
  }

  divide(v: Vec3Like | number): Vector3 {
    return typeof v === 'number'
      ? new Vector3(this.x / v, this.y / v, this.z / v)
      : new Vector3(this.x / v.x, this.y / v.y, this.z / v.z);
  }

  length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
  }

  unit(): Vector3 {
    const l = this.length();
    return l === 0 ? new Vector3() : this.divide(l);
  }

  dot(v: Vec3Like): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }

  cross(v: Vec3Like): Vector3 {
    return new Vector3(
      this.y * v.z - this.z * v.y,
      this.z * v.x - this.x * v.z,
      this.x * v.y - this.y * v.x,
    );
  }

  negative(): Vector3 {
    return new Vector3(-this.x, -this.y, -this.z);
  }

  max(): number {
    return Math.max(this.x, this.y, this.z);
  }

  min(): number {
    return Math.min(this.x, this.y, this.z);
  }

  clone(): Vector3 {
    return new Vector3(this.x, this.y, this.z);
  }

  equals(v: Vec3Like): boolean {
    return !!v && this.x === v.x && this.y === v.y && this.z === v.z;
  }

  toArray(): Vec3 {
    return [this.x, this.y, this.z];
  }

  toString(): string {
    return `Vector3(${this.x.toFixed(3)}, ${this.y.toFixed(3)}, ${this.z.toFixed(3)})`;
  }
}

export function unsafeToVec(v: unknown): Vector3 {
  if (v instanceof Vector3) 
    return v.clone();
  
  return new Vector3(v as Vec3Like);
}

export function isVec3(v: unknown): v is Vec3 {
  return Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n));
}