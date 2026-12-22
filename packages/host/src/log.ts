const paint = (code: number) => (s: string) => 
  `\x1b[${code}m${s}\x1b[0m`;

export const color = {
  gray: paint(90),
  red: paint(31),
  green: paint(32),
  yellow: paint(33),
  blue: paint(34),
  magenta: paint(35),
  cyan: paint(36),
  bold: paint(1),
};

// Dehs: [TODO] add argument for running.
const quiet = !!process.env.SHADOWRAGE_QUIET;

export const log = {
  info: (...a: unknown[]) => 
    console.log(color.cyan('[shadow-rage]'), ...a),
  warn: (...a: unknown[]) => 
    console.warn(color.yellow('[shadow-rage:hint]'), ...a),
  error: (...a: unknown[]) => 
    console.error(color.red('[shadow-rage:error]'), ...a),
  event: (...a: unknown[]) => {
    if (!quiet) 
      console.log(color.gray('[event]'), ...a);
  },
};

const warned = new Set<string>();

export function warnOnce(key: string, msg: string): boolean {
  if (warned.has(key)) 
    return false;

  warned.add(key);
  log.warn(msg);
  return true;
}

export function preview(args: unknown[], max = 200): string {
  let s: string;
  try {
    s = JSON.stringify(args, (_k, v) => {
      if (v && typeof v === 'object' && 
        typeof v.type === 'string' && 
        typeof v.id === 'number' && 
        v.vars instanceof Map) {
        return `<${v.type}#${v.id}>`;
      }

      return v;
    });
  } catch {
    s = String(args);
  }
  return s.length > max ? s.slice(0, max) + '...' : s;
}
