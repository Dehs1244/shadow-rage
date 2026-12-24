import { log } from './log';

export type Handler = (...args: any[]) => unknown;

export class ServerEvents {
  private handlers = new Map<string, Handler[]>();
  private commands = new Map<string, Handler>();
  private procs = new Map<string, Handler>();

  private _delayInit = false;
  private delayedJoins: (() => void)[] = [];

  get delayInitialization(): boolean {
    return this._delayInit;
  }

  set delayInitialization(v: boolean) {
    this._delayInit = Boolean(v);

    if (!this._delayInit) {
      const queued = this.delayedJoins.splice(0);
      if (queued.length)
        log.info(`mp.events.delayInitialization = false. letting ${queued.length} player(s) in`);

      for (const callback of queued) {
        callback();
      }
    }
  }

  readonly raw = {
    add: (name: string | Record<string, Handler>, fn?: Handler) =>
      ServerEvents.prototype.add.call(this, name, fn),
    remove: (name: string | string[], fn?: Handler) =>
      ServerEvents.prototype.remove.call(this, name, fn),
    call: (name: string, ...args: unknown[]) =>
      ServerEvents.prototype.call.call(this, name, ...args),
    getAllOf: (name: string) =>
      ServerEvents.prototype.getAllOf.call(this, name),
  };

  onError: (text: string) => void = () => { };

  whenInitialized(callback: () => void): void {
    if (this._delayInit)
      this.delayedJoins.push(callback);
    else
      callback();
  }

  rejectsConnection(args: unknown[]): boolean {
    let reject = false;
    for (const fn of [...(this.handlers.get('incomingConnection') ?? [])]) {
      if (this.invoke('event "incomingConnection"', fn, args) === true)
        reject = true;
    }
    return reject;
  }

  add(name: string | Record<string, Handler>, callback?: Handler): void {
    if (typeof name === 'object' && name) {
      for (const [k, f] of Object.entries(name)) {
        this.add(k, f);
      }

      return;
    }

    if (typeof callback !== 'function') {
      log.warn(`mp.events.add("${name}") called without a function`);
      return;
    }

    const list = this.handlers.get(name) ?? [];
    list.push(callback);

    this.handlers.set(name, list);
  }

  remove(name: string | string[], fn?: Handler): void {
    if (Array.isArray(name)) {
      for (const n of name) {
        this.remove(n, fn)
      };

      return;
    }

    if (!fn) {
      this.handlers.delete(name);
      return;
    }

    const list = this.handlers.get(name);
    if (!list) 
      return;

    const i = list.indexOf(fn);
    if (i >= 0) 
      list.splice(i, 1);
  }

  call(name: string, ...args: unknown[]): void {
    this.dispatch(name, args);
  }

  getAllOf(name: string): Handler[] {
    return [...(this.handlers.get(name) ?? [])];
  }

  reset(): void {
    this.handlers.clear();
    this.commands.clear();
    this.procs.clear();
  }

  dispatch(name: string, args: unknown[]): number {
    const list = this.handlers.get(name);
    if (!list || list.length === 0) 
      return 0;

    for (const fn of [...list]) { 
      this.invoke(`event "${name}"`, fn, args);
    }

    return list.length;
  }

  invoke(ctx: string, fn: Handler, args: unknown[]): unknown {
    try {
      const r = fn(...args);
      if (r && typeof (r as Promise<unknown>).then === 'function') {
        (r as Promise<unknown>).catch((e) => this.report(ctx, e));
      }

      return r;
    } catch (e) {
      this.report(ctx, e);
      return undefined;
    }
  }

  report(ctx: string, e: unknown): void {
    log.error(`Unhandled error in server ${ctx}:`, e);

    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    this.onError(`Server error in ${ctx}: ${msg}`);
  }

  addCommand(name: string | Record<string, Handler>, fn?: Handler): void {
    if (typeof name === 'object' && name) {
      for (const [k, f] of Object.entries(name)) {
        this.addCommand(k, f);
      }

      return;
    }
    if (typeof fn !== 'function') 
      return;

    if (this.commands.has(name)) 
      log.warn(`Command "/${name}" registered twice`);

    this.commands.set(name, fn);
  }

  getCommand(name: string): Handler | undefined {
    return this.commands.get(name) ?? this.commands.get(name.toLowerCase());
  }

  // --- procs (callRemoteProc) -----------------------------------------------

  addProc(name: string | Record<string, Handler>, fn?: Handler): void {
    if (typeof name === 'object' && name) {
      for (const [k, f] of Object.entries(name)) {
        this.addProc(k, f);
      }

      return;
    }
    if (typeof fn !== 'function') 
      return;

    if (this.procs.has(name)) 
      log.warn(`Proc "${name}" registered twice; the last one wins`);
    this.procs.set(name, fn);
  }

  getProc(name: string): Handler | undefined {
    return this.procs.get(name);
  }
}
