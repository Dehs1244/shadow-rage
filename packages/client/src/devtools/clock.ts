export function clock(t: number): string {
  const d = new Date(t);

  return clockNicefy([d.getHours(), d.getMinutes(), d.getSeconds()]);
}

export function clockNicefy(time: number[]): string {
    return time.map((n) => String(n).padStart(2, '0')).join(':');
}