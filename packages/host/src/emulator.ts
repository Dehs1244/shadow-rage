import { Entity } from "./entities";
import { joaat } from "@shadow-rage/shared";

import * as logger from './log';

export function defineEntityNoops(
    cls: abstract new (...args: any[]) => Entity,
    prefix: string,
    noops: Record<string, unknown>,
): void {
    for (const [name, ret] of Object.entries(noops)) {
        Object.defineProperty(cls.prototype, name, {
            value: function () {
                logger.warnOnce(`${prefix}.${name}`, `${prefix}.${name}() is not emulated by Shadow Rage (no-op)`);
                return typeof ret === 'function' ?
                    (ret as () => unknown)() : ret;
            },
            configurable: true,
            writable: true,
        });
    }
}

export function playerIdentity(name: string): { rgscId: string; serial: string } {
    const key = name.toLowerCase();
    const h = (seed: number) => (joaat(`${seed}:${key}`) >>> 0).toString(16).padStart(8, '0');
    return {
        rgscId: String(100000000 + (joaat(`rgsc:${key}`) >>> 0) % 900000000),
        serial: h(1) + h(2) + h(3) + h(4),
    };
}

export function defineEntitySynced(
    cls: abstract new (...args: any[]) => Entity,
    names: string[]): void {
    for (const name of names) {
        Object.defineProperty(cls.prototype, name, {
            get(this: Entity) {
                return this.props[name];
            },

            set(this: Entity, v: unknown) {
                this.props[name] = v;
                this.world.entityChanged(this, { [name]: v });
            },

            configurable: true,
            enumerable: true,
        });
    }
}