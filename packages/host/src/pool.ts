import { distSq, type EntityType, type Vec3Like } from '@shadow-rage/shared';
import type { Entity, Player } from './entities';
import type { World } from './world';

export class Pool<T extends Entity> implements Iterable<T> {
  protected items = new Map<number, T>();
  new?: (...args: any[]) => T;

  constructor(readonly type: EntityType) { }

  allocId(): number {
    let i = 0;
    while (this.items.has(i)) i++;
    return i;
  }

  /** 
   * @internal 
  */
  _add(e: T): void {
    this.items.set(e.id, e);
  }

  /** 
   * @internal 
  */
  _delete(e: T): void {
    if (this.items.get(e.id) === e) this.items.delete(e.id);
  }

  at(id: number): T | null {
    return this.items.get(Number(id)) ?? null;
  }

  exists(e: T | number | null | undefined): boolean {
    if (e === null || e === undefined) return false;
    if (typeof e === 'number') return this.items.has(e);
    return this.items.get(e.id) === e && !e.destroyed;
  }

  get length(): number {
    return this.items.size;
  }

  get size(): number {
    return this.items.size;
  }

  toArray(): T[] {
    return [...this.items.values()];
  }

  forEach(fn: (e: T, id: number) => void): void {
    for (const e of this.toArray()) fn(e, e.id);
  }

  forEachInDimension(dimension: number, fn: (e: T) => void): void {
    for (const e of this.toArray()) if (e.dimension === dimension) fn(e);
  }

  forEachInRange(
    position: Vec3Like,
    range: number,
    dimOrFn: number | ((e: T) => void),
    maybeFn?: (e: T) => void,
  ): void {
    const fn = typeof dimOrFn === 'function' ? dimOrFn : maybeFn;
    const dim = typeof dimOrFn === 'number' ? dimOrFn : undefined;

    if (!fn)
      return;

    const r2 = range * range;
    for (const e of this.toArray()) {
      if (dim !== undefined && e.dimension !== dim)
        continue;
      if (distSq(e._pos, position) <= r2)
        fn(e);
    }
  }

  getClosest(position: Vec3Like, limit?: number): T | T[] | null {
    const sorted =
      this.toArray().sort((a, b) => distSq(a._pos, position) - distSq(b._pos, position));

    if (limit === undefined)
      return sorted[0] ?? null;
    return sorted.slice(0, limit);
  }

  getClosestInDimension(position: Vec3Like, dimension: number, limit?: number): T | T[] | null {
    const sorted = this.toArray()
      .filter((e) => e.dimension === dimension)
      .sort((a, b) => distSq(a._pos, position) - distSq(b._pos, position));

    if (limit === undefined)
      return sorted[0] ?? null;
    return sorted.slice(0, limit);
  }

  [Symbol.iterator](): Iterator<T> {
    return this.toArray()[Symbol.iterator]();
  }
}

export class PlayerPool extends Pool<Player> {
  constructor(private world: World) {
    super('player');
  }

  broadcast(text: string): void {
    for (const p of this.toArray()) p.outputChatBox(text);
  }

  broadcastInRange(position: Vec3Like, range: number, dimOrText: number | string, text?: string): void {
    const msg = typeof dimOrText === 'string' ? dimOrText : String(text);
    const dim = typeof dimOrText === 'number' ? dimOrText : undefined;

    this.forEachInRange(position, range, (p) => {
      if (dim === undefined || p.dimension === dim) p.outputChatBox(msg);
    });
  }

  broadcastInDimension(dimension: number, text: string): void {
    this.forEachInDimension(dimension, (p) => p.outputChatBox(text));
  }

  call(a: string | Player[], b?: unknown, c?: unknown): void {
    if (Array.isArray(a)) {
      for (const p of a) {
        this.world.callClient(p, String(b), c as unknown[], 'mp.players.call');
      }
    } else {
      for (const p of this.toArray()) {
        this.world.callClient(p, a, b as unknown[], 'mp.players.call');
      }
    }
  }

  callUnreliable(a: string | Player[], b?: unknown, c?: unknown): void {
    this.call(a, b, c);
  }

  callInRange(position: Vec3Like, range: number, eventName: string, args?: unknown[]): void {
    this.forEachInRange(position, range, (p) =>
      this.world.callClient(p, eventName, args, 'mp.players.callInRange'),
    );
  }

  callInDimension(dimension: number, eventName: string, args?: unknown[]): void {
    this.forEachInDimension(dimension, (p) =>
      this.world.callClient(p, eventName, args, 'mp.players.callInDimension'),
    );
  }
}
