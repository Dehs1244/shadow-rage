import { stripGta } from '../utils/strings';

interface TextOpts {
  font?: number;
  color?: number[];
  scale?: number[];
  outline?: boolean;
  centre?: boolean;
}

/**
 * Immediate-mode 2D overlay for mp.game.graphics.drawText / drawRect,
 * cleared every frame before the "render" event fires.
 */
export class Draw2D {
  private ctx: CanvasRenderingContext2D;

  constructor(
    private canvas: HTMLCanvasElement,
    private project: (pos: { x: number; y: number; z: number }) => { x: number; y: number } | null,
  ) {
    this.ctx = canvas.getContext('2d')!;
  }

  private get W(): number {
    return this.canvas.clientWidth || window.innerWidth;
  }

  private get H(): number {
    return this.canvas.clientHeight || window.innerHeight;
  }

  begin(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.floor(this.W * dpr);
    const h = Math.floor(this.H * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.clearRect(0, 0, this.W, this.H);
  }

  text(text: string, pos: number[], opts: TextOpts = {}): void {
    if (!Array.isArray(pos)) return;
    let x: number;
    let y: number;
    if (pos.length >= 3) {
      const p = this.project({ x: pos[0], y: pos[1], z: pos[2] });
      if (!p) return;
      x = p.x;
      y = p.y;
    } else {
      x = pos[0] * this.W;
      y = pos[1] * this.H;
    }
    const scale = Array.isArray(opts.scale) ? opts.scale[1] ?? opts.scale[0] : 0.35;
    const px = Math.max(8, scale * this.H * 0.058);
    const [r, g, b, a] = opts.color ?? [255, 255, 255, 255];
    const ctx = this.ctx;
    ctx.font = `${opts.font === 4 || opts.font === 7 ? '600' : '500'} ${px}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = opts.centre === false ? 'left' : 'center';
    ctx.textBaseline = 'top';
    const lines = stripGta(text).split('\n');
    lines.forEach((line, i) => {
      const ly = y + i * px * 1.15;
      if (opts.outline !== false) {
        ctx.lineWidth = Math.max(2, px / 8);
        ctx.strokeStyle = `rgba(0,0,0,${(a / 255) * 0.9})`;
        ctx.strokeText(line, x, ly);
      }
      ctx.fillStyle = `rgba(${r},${g},${b},${a / 255})`;
      ctx.fillText(line, x, ly);
    });
  }

  /** GTA drawRect: x/y is the centre, all values normalised 0..1. */
  rect(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number): void {
    const W = this.W;
    const H = this.H;
    this.ctx.fillStyle = `rgba(${r},${g},${b},${a / 255})`;
    this.ctx.fillRect((x - w / 2) * W, (y - h / 2) * H, w * W, h * H);
  }
}
