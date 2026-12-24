import { ClientEntity } from "./entities";
import nativeDb from './native-db.json';

import { Runtime } from "./runtime";

import { Vector3 } from "@shadow-rage/shared";

export namespace ShadowRageClientEmulator {
    export function defineNativeStubs(cls: new (...a: any[]) => ClientEntity, prefix: string, names: Record<string, unknown>) {
        for (const [name, ret] of Object.entries(names)) {
            if (name in cls.prototype)
                continue;

            Object.defineProperty(cls.prototype, name, {
                value: function (this: ClientEntity, ...args: unknown[]) {
                    this.rt.devlog.native(`${prefix}.${name}`, args, false);

                    return typeof ret === 'function' ? (ret as () => unknown)() : ret;
                },

                configurable: true,
                writable: true,
            });
        }
    }
}

export function makeStub(rt: Runtime, path: string): any {
    const fn = function () { };
    return new Proxy(fn, {
        get(_t, key) {
            if (key === Symbol.toPrimitive)
                return (hint: string) => (hint === 'string' ? '' : 0);

            if (key === 'toString')
                return () => '';

            if (key === 'valueOf')
                return () => 0;

            if (key === 'toJSON')
                return () => null;

            if (typeof key === 'symbol' || key === 'then')
                return undefined;

            return makeStub(rt, `${path}.${String(key)}`);
        },
        apply(_t, _this, args) {
            rt.devlog.native(path, args, false);

            const name = path.slice(path.lastIndexOf('.') + 1);

            if (/^(get|is|has|does|are|can|was)[A-Z0-9_]/.test(name))
                return stubReturn('', name, args);
            return makeStub(rt, `${path}()`);
        },
    });
}

/** 
 * Dehs: see scripts/gen-native-db.ts. 
*/
type Kind = 'v'
    | 'n'
    | 'b'
    | 's'
    | 'V'
    | 'a'
    | 'u'
    | { [k: string]: Kind };

export const DB = nativeDb as unknown as {
    game: Record<string, Record<string, Kind>>;
    aliases: Record<string, string>;
    entity: Record<string, Record<string, Kind>>;
};

/** A value of the right type for a native Shadow Rage doesn't emulate. */
export function defaultFor(kind: Kind): unknown {
    switch (kind) {
        case 'n':
            return 0;
        case 'b':
            return false;
        case 's':
            return '';
        case 'V':
            return new Vector3();
        case 'a':
            return [];
        case 'v':
        case 'u':
            return undefined;
        default: {
            const o: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(kind)) o[k] = defaultFor(v);
            return o;
        }
    }
}
// ====

export namespace ShadowNativeKKind {
    // Dehs: mp.game.<ns>.<name>..
    export function game(ns: string, name: string): Kind | undefined {
        return DB.game[DB.aliases[ns] ?? ns]?.[name];
    }

    export function entity(type: string, name: string): Kind | undefined {
        return DB.entity[type]?.[name];
    }
}


export function stubReturn(ns: string, name: string, args: unknown[]): unknown {
    const kind = ShadowNativeKKind.game(ns, name);
    if (kind !== undefined)
        return ns === 'gxt' && name === 'get' ? String(args[0] ?? '') : defaultFor(kind);

    const n = name.toLowerCase();
    if (ns === 'gxt' && n === 'get')
        return String(args[0] ?? '');

    if (/^(is|has|does|are|can|was|should)[a-z0-9]/i.test(name) || /^(isnt|doesnt)/.test(n))
        return false;

    if (/^get.*(coord|pos|offset|vector|rot|velocity|forward|bone|direction)/.test(n))
        return new Vector3();

    if (/(labeltext|string|name|text|gxt|label)$/.test(n) || /^get.*(name|text|string|label)/.test(n))
        return '';

    return 0;
}