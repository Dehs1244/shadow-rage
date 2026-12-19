import { ENTITY_TAG, Vector3 } from '@shadow-rage/shared';

export type Direction = 'C -> S' | 'S -> C' | 'CEF -> C' | 'C -> CEF' | 'local' | 'proc';

export interface LogEntry {
  time: number;
  dir: Direction;
  name: string;
  args: string;
}

export interface Issue {
  time: number;
  level: 'info' | 'warn' | 'error';
  text: string;
  count: number;
}

export interface NativeStat {
  count: number;
  emulated: boolean;
  lastArgs: string;
}

const MAX_EVENTS = 1000;
const MAX_ISSUES = 300;

export class Devlog {
  readonly events: LogEntry[] = [];
  readonly issues: Issue[] = [];
  readonly natives = new Map<string, NativeStat>();
  version = 0;
  unseenIssues = 0;

  event(dir: Direction, name: string, args: unknown[]): void {
    this.events.push({ time: Date.now(), dir, name, args: preview(args) });
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    this.version++;
  }

  issue(level: Issue['level'], text: string): void {
    const existing = this.issues.find((i) => i.text === text && i.level === level);
    if (existing) {
      existing.count++;
      existing.time = Date.now();
    } else {
      this.issues.push({ time: Date.now(), level, text, count: 1 });
      if (this.issues.length > MAX_ISSUES) this.issues.shift();
      const prefix = '[Shadow Rage]';
      if (level === 'error') console.error(prefix, text);
      else if (level === 'warn') console.warn(prefix, text);
      else console.info(prefix, text);
    }
    if (level !== 'info') this.unseenIssues++;
    this.version++;
  }

  native(name: string, args: unknown[], emulated: boolean): void {
    let s = this.natives.get(name);
    if (!s) {
      s = { count: 0, emulated, lastArgs: '' };
      this.natives.set(name, s);
      this.version++;
    }
    s.count++;
    if (s.count % 60 === 1) s.lastArgs = preview(args, 120);
  }
}

export function preview(args: unknown, max = 300): string {
  let s: string;
  try {
    // Dehs: [TODO] Custom object display for devlogs.
    s = JSON.stringify(args, (_k, v) => {
      if (v && typeof v === 'object' && v[ENTITY_TAG]) 
        return `<${v.type}#${v.remoteId ?? v.id}>`;
      
      if (v instanceof Vector3) 
        return `V3(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
      
      if (typeof v === 'function') 
        return '<function>';
      return v;
    });
  } catch {
    s = String(args);
  }
  
  if (s === undefined) 
    s = 'undefined';

  
  return s.length > max ? s.slice(0, max) + '…' : s;
}
