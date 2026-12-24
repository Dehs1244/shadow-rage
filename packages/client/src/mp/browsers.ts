import { PACKAGE_PATH } from '@shadow-rage/shared';
import type { Runtime } from './runtime';


function cloneForCef(args: unknown[]): unknown[] {
  try {
    return JSON.parse(JSON.stringify(args ?? [], (_k, v) => (v === undefined ? null : v)));
  } catch {
    return [];
  }
}

const BRIDGE_TAG = '<script src="/__shadowrage/cef-bridge.js"></script>';

function decodeHtmlDataUrl(url: string): string | null {
  const m = /^data:text\/html([^,]*),([\s\S]*)$/i.exec(url);
  if (!m) 
    return null;

  const meta = m[1].toLowerCase();
  try {
    if (meta.includes(';base64')) {
      const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    }
    try {
      return decodeURIComponent(m[2]);
    } catch {
      return m[2];
    }
  } catch {
    return null;
  }
}

function injectBridge(html: string): string {
  const head = /<head[^>]*>/i.exec(html);
  return head
    ? html.slice(0, head.index + head[0].length) + BRIDGE_TAG + html.slice(head.index + head[0].length)
    : BRIDGE_TAG + html;
}

const SOLID_TAGS = new Set(
  [
    'IMG',
    'CANVAS',
    'SVG',
    'VIDEO',
    'INPUT',
    'TEXTAREA',
    'SELECT',
    'BUTTON',
    'A',
    'LABEL',
    'IFRAME'
  ]
);

// Dehs: some problem with detecting opaque i think, some elements opaque not properly, need to fix that.
function opaqueAt(iframe: HTMLIFrameElement, x: number, y: number): boolean {
  const r = iframe.getBoundingClientRect();

  if (x < r.left || y < r.top || x >= r.right || y >= r.bottom)
    return false;

  let doc: Document | null = null;

  try {
    doc = iframe.contentDocument;
  } catch {
    return true;
  }

  if (!doc)
    return false;

  const el = doc.elementFromPoint(x - r.left, y - r.top);

  if (!el || el === doc.documentElement || el === doc.body)
    return false;

  if (SOLID_TAGS.has(el.tagName.toUpperCase()))
    return true;

  const win = doc.defaultView;
  if (!win)
    return true;

  const cs = win.getComputedStyle(el);
  const bg = cs.backgroundColor;
  const transparentBg = bg === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(bg);

  if (!transparentBg
    || cs.backgroundImage !== 'none'
    || cs.cursor === 'pointer')
    return true;
  if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor !== 'transparent')
    return true;

  for (const n of Array.from(el.childNodes)) {
    if (n.nodeType === 3 && n.textContent && n.textContent.trim())
      return true;
  }

  return false;
}

export class Browser {
  readonly iframe: HTMLIFrameElement;
  private _url = '';
  private _active = true;
  /** @internal */
  domReady = false;

  /** @internal */
  isChat = false;

  private pending: Array<() => void> = [];

  destroyed = false;
  inputEnabled = true;
  mouseInputEnabled = true;
  orderId = 0;

  get type(): string {
    return 'browser';
  }

  get url(): string {
    return this._url;
  }
  set url(url: string) {
    this._url = String(url);
    this.domReady = false;
    void this.mgr.navigate(this, this._url);
  }

  get active(): boolean {
    return this._active;
  }
  set active(v: boolean) {
    this._active = !!v;
    this.iframe.style.display = this._active ? '' : 'none';
  }

  constructor(
    private mgr: BrowserManager,
    readonly id: number,
    url: string,
  ) {
    this.iframe = document.createElement('iframe');
    this.iframe.className = 'cef-browser';
    this.iframe.dataset.browserId = String(id);
    this.iframe.setAttribute('allowtransparency', 'true');
    this.iframe.style.zIndex = String(id + 1);
    mgr.container.appendChild(this.iframe);
    this.url = url;
  }

  execute(code: string): void {
    if (this.destroyed)
      return;

    this.mgr.rt.devlog.event('C -> CEF', `execute #${this.id}`, [String(code).slice(0, 200)]);

    const run = () => {
      try {
        (this.iframe.contentWindow as any).eval(String(code));
      } catch (e) {
        this.mgr.rt.devlog.issue('error', `browser.execute() threw inside browser #${this.id}: ${String(e)}`);
      }
    };

    if (this.domReady)
      run();
    else {
      this.mgr.rt.devlog.issue(
        'warn',
        `browser.execute() on browser #${this.id} before "browserDomReady". In RAGE this code can be lost; Shadow Rage queued it.`,
      );

      this.pending.push(run);
    }
  }

  call(eventName: string, ...args: unknown[]): void {
    if (this.destroyed)
      return;

    this.mgr.rt.devlog.event('C -> CEF', eventName, args);

    const run = () => {
      const bridge = (this.iframe.contentWindow as any)?.__shadowrageCef;

      if (!bridge) {
        this.mgr.rt.devlog.issue('warn', `browser #${this.id} has no CEF bridge (is it a cross-origin URL?)`);
        return;
      }
      bridge.dispatch(String(eventName), cloneForCef(args));
    };

    if (this.domReady)
      run();
    else {
      this.mgr.rt.devlog.issue(
        'warn',
        `browser.call("${eventName}") before "browserDomReady" on browser #${this.id}. In RAGE this can be lost; Shadow Rage queued it.`,
      );

      this.pending.push(run);
    }
  }

  // Dehs: [TODO] browser callProc emulation.
  callProcAsync(eventName: string, ...args: unknown[]): Promise<unknown> {
    this.mgr.rt.devlog.issue('warn', 'browser.callProc is not emulated yet. resolved with undefined');
    this.call(eventName, ...args);

    return Promise.resolve(undefined);
  }

  reload(_ignoreCache?: boolean): void {
    this.url = this._url;
  }

  markAsChat(): void {
    this.isChat = true;
    this.mgr.rt.chat.setCustomChat(this);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.iframe.remove();
    this.mgr.remove(this);
  }

  /** @internal */
  flushPending(): void {
    const list = this.pending;
    this.pending = [];
    for (const fn of list) fn();
  }
}

export class BrowserManager {
  private items = new Map<number, Browser>();
  private seq = 0;

  get length(): number {
    return this.items.size;
  }

  constructor(
    readonly rt: Runtime,
    readonly container: HTMLElement,
  ) {
    (window as any).__shadowrage = {
      cefTrigger: (id: number, name: string, args: unknown[]) =>
        this.onTrigger(id, name, args),
      cefInvoke: (id: number, name: string, args: unknown[]) =>
        this.onInvoke(id, name, args),
      cefDomReady: (id: number) =>
        this.onDomReady(id),
      cefKey: (id: number, type: 'keydown' | 'keyup', keyCode: number, repeat: boolean) =>
        this.rt.input.fromCef(type, keyCode, repeat),
      cefError: (id: number, text: string) =>
        this.rt.devlog.issue('error', `CEF #${id}: ${text}`),
      cefWarn: (id: number, text: string) =>
        this.rt.devlog.issue('warn', `CEF #${id}: ${text}`),
      cefPointer: (id: number, x: number, y: number) => {
        const r = this.at(id)?.iframe.getBoundingClientRect();
        if (r) this.hitTest(r.left + x, r.top + y);
      },
    };

    window.addEventListener('mousemove', (e) =>
      this.hitTest(e.clientX, e.clientY), true);

    this.setCursor(false);
  }

  hitTest(x: number, y: number): void {
    const list = this.toArray()
      .filter((b) => b.active && !b.destroyed)
      .sort((a, b) => Number(b.iframe.style.zIndex) - Number(a.iframe.style.zIndex));

    let target: Browser | null = null;

    for (const b of list) {
      if (opaqueAt(b.iframe, x, y)) {
        target = b;
        break;
      }
    }

    for (const b of list) {
      const pass = target !== null && Number(b.iframe.style.zIndex) > Number(target.iframe.style.zIndex);
      const off = target === null;
      b.iframe.style.pointerEvents = pass || off ? 'none' : '';
    }
  }

  new(url: string): Browser {
    const b = new Browser(this, ++this.seq, url);
    this.items.set(b.id, b);
    this.rt.devlog.event('local', 'browserCreated', [b.id, url]);
    this.rt.events._dispatch('browserCreated', [b]);
    this.setCursor(this.rt.cursorVisible);
    return b;
  }

  at(id: number): Browser | null {
    return this.items.get(Number(id)) ?? null;
  }

  exists(b: Browser | number): boolean {
    return typeof b === 'number'
      ? this.items.has(b) :
      this.items.get(b?.id) === b;
  }

  toArray(): Browser[] {
    return [...this.items.values()];
  }

  forEach(fn: (b: Browser, id: number) => void): void {
    for (const b of this.toArray()) {
      fn(b, b.id);
    }
  }

  [Symbol.iterator](): Iterator<Browser> {
    return this.toArray()[Symbol.iterator]();
  }

  /** @internal */
  remove(b: Browser): void {
    this.items.delete(b.id);
  }

  resolveUrl(url: string): { src: string; sameOrigin: boolean } {
    const m = /^(?:package:\/\/|https?:\/\/package\/)(.*)$/i.exec(url);
    if (m)
      return {
        src: PACKAGE_PATH + m[1].replace(/^\/+/, ''),
        sameOrigin: true
      };

    if (url.startsWith('/'))
      return { src: url, sameOrigin: true };

    try {
      const u = new URL(url, location.href);
      return {
        src: u.href,
        sameOrigin: u.origin === location.origin
      };
    } catch {
      return {
        src: url,
        sameOrigin: false
      };
    }
  }

  /** @internal */
  async navigate(b: Browser, url: string): Promise<void> {
    const html = decodeHtmlDataUrl(url);

    if (html !== null) {
      b.iframe.onload = null;
      b.iframe.removeAttribute('src');
      b.iframe.srcdoc = injectBridge(html);
      return;
    }

    if (b.iframe.hasAttribute('srcdoc')) 
      b.iframe.removeAttribute('srcdoc');

    const { src, sameOrigin } = this.resolveUrl(url);

    if (!sameOrigin) {
      this.rt.devlog.issue(
        'warn',
        `Browser #${b.id} loads a cross-origin URL (${url}). Shadow Rage cant inject the CEF bridge there, so mp.trigger / browser.call won't work. Serve the UI from client_packages (package://) for full emulation.`,
      );

      b.iframe.src = src;
      b.iframe.onload = () => this.onDomReady(b.id);
      return;
    }

    b.iframe.onload = null;

    try {
      const res = await fetch(src, { cache: 'no-store' });
      if (!res.ok) {
        this.rt.devlog.issue('error', `Browser #${b.id} failed to load ${url} (HTTP ${res.status})`);
        this.rt.events._dispatch('browserLoadingFailed', [b]);
        return;
      }

    } catch (e) {
      this.rt.devlog.issue('error', `Browser #${b.id} failed to load ${url}: ${String(e)}`);
      this.rt.events._dispatch('browserLoadingFailed', [b]);
      return;
    }
    if (!b.destroyed) 
      b.iframe.src = src;
  }

  setCursor(visible: boolean): void {
    this.container.classList.toggle('cursor-visible', visible);

    if (visible) {
      const top = this.toArray()
        .filter((b) => b.active)
        .sort((a, b) => b.id - a.id)[0];
      top?.iframe.focus();
    } else if (document.activeElement instanceof HTMLIFrameElement) {
      document.activeElement.blur();
      window.focus();
    }
  }

  private onDomReady(id: number): void {
    const b = this.items.get(id);
    if (!b || b.domReady) return;
    b.domReady = true;
    this.rt.devlog.event('local', 'browserDomReady', [id, b.url]);
    this.rt.events._dispatch('browserDomReady', [b]);
    b.flushPending();
  }

  private onTrigger(id: number, name: string, args: unknown[]): void {
    const b = this.items.get(id);
    if (!b) 
      return;

    if (args.some((a) => a !== null && typeof a === 'object')) {
      this.rt.devlog.issue(
        'warn',
        `mp.trigger("${name}") from CEF passed an object or array. RAGEs CEF bridge is meant for primitive arguments JSON.stringify it to be safe.`,
      );
    }

    const cloned = cloneForCef(args);
    this.rt.devlog.event('CEF -> C', name, cloned);
    const n = this.rt.events._dispatch(String(name), cloned);
    if (n === 0) 
      this.rt.devlog.issue('warn', `CEF triggered "${name}" but no client handler is registered`);
  }

  private onInvoke(id: number, name: string, args: unknown[]): void {
    const b = this.items.get(id);
    this.rt.devlog.event('CEF -> C', `invoke:${name}`, args);
    switch (name) {
      case 'focus':
        if (args[0]) b?.iframe.focus();
        else b?.iframe.blur();
        return;
      case 'chatMessage':
        this.rt.chat.submit(String(args[0] ?? ''));
        return;
      case 'command':
        this.rt.chat.submit('/' + String(args[0] ?? ''));
        return;
      case 'setTypingInChatState':
        this.rt.chat.customTyping = !!args[0];
        return;
      default:
        this.rt.devlog.issue('info', `mp.invoke("${name}") from CEF is not emulated`);
    }
  }
}