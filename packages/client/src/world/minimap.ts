import type { Runtime } from '../mp/runtime';
import { blipColor } from './colors';

const SIZE = 200;
 // Dehs: metres from centre to edge.
const RANGE = 160;

export class Minimap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  visible = true;
  waypoint: [number, number] | null = null;

  constructor(
    private rt: Runtime,
    container: HTMLElement,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'minimap';
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = SIZE * dpr;
    this.canvas.height = SIZE * dpr;
    this.canvas.style.width = `calc(${SIZE}px + 60px)`;
    this.canvas.style.height = `${SIZE}px`;
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
  }

  draw(): void {
    const show = this.visible && this.rt.hudVisible;
    this.canvas.style.display = show ? '' : 'none';
    const lp = this.rt.local;
    if (!show || !lp) return;

    const ctx = this.ctx;
    const c = SIZE / 2;
    const scale = c / RANGE;
    const px = lp._pos.x;
    const py = lp._pos.y;
    const toScreen = (x: number, y: number): [number, number] => [c + (x - px) * scale, c - (y - py) * scale];

    ctx.save();
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.beginPath();
    //ctx.arc(c, c, c - 1, 0, Math.PI * 2);
    //ctx.clip();
    ctx.fillStyle = 'rgba(20, 28, 24, 0.82)';
    ctx.fillRect(0, 0, SIZE, SIZE);

    const terrain = this.rt.scene.terrain;

    if (terrain?.mapImage) {
      const t = terrain.meta.texture;
      const sx = (px - RANGE - t.x0) / t.metresPerPixel;
      const sy = (t.y0 - (py + RANGE)) / t.metresPerPixel;
      const sw = (2 * RANGE) / t.metresPerPixel;
      ctx.globalAlpha = 0.9;
      ctx.drawImage(terrain.mapImage, sx, sy, sw, sw, 0, 0, SIZE, SIZE);
      ctx.globalAlpha = 1;
    } else this.drawGrid(px, py, toScreen);

    ctx.fillStyle = 'rgba(200,200,200,0.6)';
    for (const v of this.rt.vehicles.streamed) {
      const [sx, sy] = toScreen(v._pos.x, v._pos.y);
      ctx.fillRect(sx - 2, sy - 3, 4, 6);
    }

    for (const p of this.rt.players.streamed) {
      if (p === lp) continue;
      const [sx, sy] = toScreen(p._pos.x, p._pos.y);
      ctx.fillStyle = '#f0883e';
      ctx.beginPath();
      ctx.arc(sx, sy, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.font = '10px system-ui, sans-serif';
    for (const b of this.rt.blips.streamed) {
      const p = b.props;
      let [sx, sy] = toScreen(b._pos.x, b._pos.y);
      const dx = sx - c;
      const dy = sy - c;
      const dist = Math.hypot(dx, dy);
      if (dist > c - 6) {
        if (p.shortRange) continue;
        sx = c + (dx / dist) * (c - 6);
        sy = c + (dy / dist) * (c - 6);
      }
      const r = 4 * Math.max(0.5, Math.min(2, Number(p.scale ?? 1)));
      ctx.fillStyle = blipColor(Number(p.color ?? 0));
      ctx.globalAlpha = Math.max(0.2, b._alpha / 255);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (this.waypoint) {
      const [sx, sy] = toScreen(this.waypoint[0], this.waypoint[1]);
      ctx.fillStyle = '#c86fd8';
      ctx.fillRect(sx - 3, sy - 3, 6, 6);
    }

    const h = (lp._heading * Math.PI) / 180;
    ctx.translate(c, c);
    ctx.rotate(-h);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', c, 13);
  }

  private drawGrid(px: number, py: number, toScreen: (x: number, y: number) => [number, number]): void {
    const ctx = this.ctx;

    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    const step = 50;

    for (let gx = Math.floor((px - RANGE) / step) * step; gx <= px + RANGE; gx += step) {
      const [sx] = toScreen(gx, 0);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, SIZE);
      ctx.stroke();
    }

    for (let gy = Math.floor((py - RANGE) / step) * step; gy <= py + RANGE; gy += step) {
      const [, sy] = toScreen(0, gy);
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(SIZE, sy);
      ctx.stroke();
    }
  }
}
