import type { Runtime } from './runtime';

// Dehs: [TODO] migrate to shared.
type Handler = () => unknown;

export const VK_LBUTTON = 0x01;
export const VK_RBUTTON = 0x02;
export const VK_MBUTTON = 0x04;


export class Input {
  readonly down = new Set<number>();

  private _justDown = new Set<number>();
  private _justUp = new Set<number>();
  private _binds = new Map<string, Handler[]>();

  constructor(private rt: Runtime) {}

  bind(keyCode: number, keydown: boolean, handler: Handler): void {
    if (typeof handler !== 'function') 
      return;

    const k = `${Number(keyCode)}:${keydown ? 1 : 0}`;
    const list = this._binds.get(k) ?? [];
    list.push(handler);
    this._binds.set(k, list);
  }

  unbind(keyCode: number, keydown: boolean, handler?: Handler): void {
    const k = `${Number(keyCode)}:${keydown ? 1 : 0}`;
    if (!handler) {
      this._binds.delete(k);
      return;
    }

    const list = this._binds.get(k);
    const i = list ? list.indexOf(handler) : -1;
    
    if (list && i >= 0) 
      list.splice(i, 1);
  }

  isDown(keyCode: number): boolean {
    return this.down.has(Number(keyCode));
  }

  isUp(keyCode: number): boolean {
    return !this.down.has(Number(keyCode));
  }

  /** 
   * @internal 
  */
  justPressed(keyCode: number): boolean {
    return this._justDown.has(keyCode);
  }

  /** 
   * @internal 
  */
  justReleased(keyCode: number): boolean {
    return this._justUp.has(keyCode);
  }

  /** 
   * @internal 
  */
  press(keyCode: number, repeat = false): void {
    if (repeat || this.down.has(keyCode)) 
      return;

    this.down.add(keyCode);
    this._justDown.add(keyCode);
    this.fire(keyCode, true);
  }

  /** 
   * @internal 
  */
  release(keyCode: number): void {
    if (!this.down.has(keyCode)) 
      return;
    
    this.down.delete(keyCode);
    this._justUp.add(keyCode);
    this.fire(keyCode, false);
  }

  /** 
   * @internal 
  */
  fromCef(type: 'keydown' | 'keyup', keyCode: number, repeat: boolean): void {
    if (type === 'keydown') 
      this.rt.handleKeyDown(keyCode, repeat, true);
    else 
      this.release(keyCode);
  }

  /** 
   * @internal 
  */
  releaseAll(): void {
    for (const k of [...this.down])  {
      this.release(k);
    }
  }

  /** 
   * @internal 
  */
  endFrame(): void {
    this._justDown.clear();
    this._justUp.clear();
  }

  private fire(keyCode: number, down: boolean): void {
    const list = this._binds.get(`${keyCode}:${down ? 1 : 0}`);
    if (!list) 
      return;

    for (const fn of [...list]) {
      this.rt.invoke(`key bind 0x${keyCode.toString(16)}`, fn, []);
    }
  }
}
