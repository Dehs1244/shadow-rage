import { ClientEntity } from "./entities";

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