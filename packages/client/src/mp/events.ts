import type { Runtime } from './runtime';

// Dehs: [TODO] migrate to shared types.
type Handler = (...args: any[]) => unknown;

const DEVLOG_QUIET_EVENTS = new Set(['render']);

export class ClientEvents {
  private _handlers = new Map<string, Handler[]>();
  private _dataHandlers = new Map<string, Handler[]>();
  private _procs = new Map<string, Handler>();
  private _procSeq = 0;
  private _pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; name: string }>();

  constructor(private rt: Runtime) { }

  add(name: string | Record<string, Handler>, fn?: Handler): void {
    if (typeof name === 'object' && name) {
      for (const [k, f] of Object.entries(name)) {
        this.add(k, f);
      }
      return;
    }

    if (typeof fn !== 'function') {
      this.rt.devlog.issue('warn', `mp.events.add("${name}") called without a function`);
      return;
    }

    const list = this._handlers.get(name) ?? [];
    list.push(fn);
    this._handlers.set(name, list);
  }

  remove(name: string | string[], fn?: Handler): void {
    if (Array.isArray(name)) {
      for (const n of name) {
        this.remove(n, fn);
      }

      return;
    }

    if (!fn) {
      this._handlers.delete(name);
      return;
    }
    const list = this._handlers.get(name);
    const i = list ? list.indexOf(fn) : -1;
    if (list && i >= 0)
      list.splice(i, 1);
  }

  reset(): void {
    this._handlers.clear();
  }

  getAllOf(name: string): Handler[] {
    return [...(this._handlers.get(name) ?? [])];
  }

  hasHandlers(name: string): boolean {
    return (this._handlers.get(name)?.length ?? 0) > 0;
  }

  call(name: string, ...args: unknown[]): void {
    if (!DEVLOG_QUIET_EVENTS.has(name))
      this.rt.devlog.event('local', name, args);

    this._dispatch(name, args);
  }

  /** 
   * @internal 
  */
  _dispatch(name: string, args: unknown[]): number {
    const list = this._handlers.get(name);
    if (!list || list.length === 0)
      return 0;

    for (const fn of [...list]) {
      this.rt.invoke(`event "${name}"`, fn, args);
    }

    return list.length;
  }

  callRemote(name: string, ...args: unknown[]): void {
    if (typeof name !== 'string' || !name) {
      this.rt.devlog.issue('warn', 'mp.events.callRemote called without an event name');
      return;
    }

    this.rt.devlog.event('C -> S', name, args);
    this.rt.net.send({ t: 'remote', name, args: this.rt.encode(args, `callRemote("${name}")`) });
  }

  callRemoteUnreliable(name: string, ...args: unknown[]): void {
    this.callRemote(name, ...args);
  }

  callRemoteProcAsync(name: string, ...args: unknown[]): Promise<any> {
    const id = ++this._procSeq;
    this.rt.devlog.event('proc', `${name} →`, args);

    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject, name });
      this.rt.net.send({ t: 'proc', id, name, args: this.rt.encode(args, `callRemoteProc("${name}")`) });

      setTimeout(() => {

        if (this._pending.delete(id)) {
          this.rt.devlog.issue('error', `callRemoteProc("${name}") timed out after 15s`);
          reject(new Error(`callRemoteProc("${name}") timed out`));
        }

      }, 15000);
    });
  }

  /** 
   * @internal 
  */
  resolveProc(id: number, ok: boolean, value: unknown, error?: string): void {
    const p = this._pending.get(id);
    if (!p)
      return;

    this._pending.delete(id);
    this.rt.devlog.event('proc', `${p.name} ←`, ok ? [value] : [`error: ${error}`]);
    if (ok)
      p.resolve(value);
    else
      p.reject(new Error(error ?? 'proc failed'));
  }

  addProc(name: string | Record<string, Handler>, fn?: Handler): void {
    if (typeof name === 'object' && name) {
      for (const [k, f] of Object.entries(name)) {
        this.addProc(k, f);
      }
      return;
    }

    if (typeof fn === 'function')
      this._procs.set(name, fn);
  }

  /** @internal */
  async runProcAsync(id: number, name: string, args: unknown[]): Promise<void> {
    const fn = this._procs.get(name);

    if (!fn) {
      this.rt.devlog.issue('warn', `Server called client proc "${name}" but it isn't registered (mp.events.addProc)`);
      this.rt.net.send({ t: 'cprocResult', id, ok: false, error: `No client proc "${name}"` });
      return;
    }

    try {
      const value = await fn(...args);
      this.rt.net.send({ t: 'cprocResult', id, ok: true, value: this.rt.encode([value], `proc "${name}"`)[0] });
    } catch (e) {
      this.rt.reportError(`proc "${name}"`, e);
      this.rt.net.send({ t: 'cprocResult', id, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  addDataHandler(key: string | Record<string, Handler>, fn?: Handler): void {
    if (typeof key === 'object' && key) {
      for (const [k, f] of Object.entries(key)) this.addDataHandler(k, f);
      return;
    }
    if (typeof fn !== 'function') return;
    const list = this._dataHandlers.get(key) ?? [];
    list.push(fn);
    this._dataHandlers.set(key, list);
  }

  /** 
   * @internal 
  */
  fireDataHandlers(entity: unknown, key: string, value: unknown, oldValue: unknown): void {
    const list = this._dataHandlers.get(key);
    if (!list)
      return;

    for (const fn of [...list]) {
      this.rt.invoke(`data handler "${key}"`, fn, [entity, value, oldValue]);
    }
  }
}
