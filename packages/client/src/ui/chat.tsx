import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Browser } from '../mp/browsers';
import type { Runtime } from '../mp/runtime';
import { chatToHtml } from '../utils/htmlutils'; 

const MAX_LINES = 100;

interface ChatState {
  lines: Array<{ id: number; html: string }>;
  visible: boolean;
  typing: boolean;
  custom: boolean;
}

export class Chat {
  private state: ChatState = { lines: [], visible: true, typing: false, custom: false };
  private listeners = new Set<() => void>();
  private nextId = 0;
  private customBrowser: Browser | null = null;
  private enabled = true;
  input: HTMLInputElement | null = null;
  customTyping = false;

  get typing(): boolean {
    return this.state.typing;
  }

  get isTyping(): boolean {
    return this.state.typing || this.customTyping;
  }

  constructor(
    private rt: Runtime,
    container: HTMLElement,
  ) {
    const mount = document.createElement('div');
    container.appendChild(mount);
    createRoot(mount).render(<ChatView chat={this} />);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = () => this.state;

  private set(patch: Partial<ChatState>, sync = false): void {
    this.state = { ...this.state, ...patch };
    const notify = () => this.listeners.forEach((l) => l());
    if (sync) flushSync(notify);
    else notify();
  }

  push(text: string): void {
    if (this.customBrowser) {
      this.callCustom('push', String(text));
      return;
    }
    const line = { id: this.nextId++, html: chatToHtml(String(text)) };
    this.set({ lines: [...this.state.lines, line].slice(-MAX_LINES) });
  }

  clear(): void {
    if (this.customBrowser) this.callCustom('clear');
    else this.set({ lines: [] });
  }

  show(v: boolean): void {
    const visible = !!v;
    if (this.customBrowser) this.callCustom('show', visible);
    this.set({ visible });
    if (!visible) this.close();
  }

  activate(v: boolean): void {
    this.enabled = !!v;
    if (this.customBrowser) this.callCustom('activate', this.enabled);
    if (!this.enabled) this.close();
  }

  open(): void {
    if (!this.state.visible || !this.enabled)
      return;

    if (this.customBrowser) {
      this.customTyping = true;
      this.callCustom('activate', true);
      this.customBrowser.iframe.focus();
      return;
    }

    this.set({ typing: true }, true);
    if (this.input) {
      this.input.value = '';
      this.input.focus();
    }
  }

  close(): void {
    if (!this.state.typing) return;
    this.set({ typing: false });
    this.input?.blur();
  }

  submit(raw: string): void {
    const text = raw.trim();
    this.customTyping = false;
    if (!text)
      return;

    if (text.startsWith('/')) {
      const cmd = text.slice(1);
      this.rt.devlog.event('C -> S', `command /${cmd}`, []);
      this.rt.events._dispatch('playerCommand', [cmd]);
      this.rt.net.send({ t: 'command', text: cmd });
    } else {
      this.rt.devlog.event('C -> S', 'chat', [text]);
      this.rt.events._dispatch('playerChat', [text]);
      this.rt.net.send({ t: 'chat', text });
    }
  }

  setCustomChat(b: Browser): void {
    this.customBrowser = b;
    this.set({ custom: true });
  }

  private callCustom(method: string, ...args: unknown[]): void {
    const b = this.customBrowser;
    if (!b || b.destroyed)
      return;

    const win = b.iframe.contentWindow as any;
    try {
      if (b.domReady && win?.chatAPI?.[method])
        win.chatAPI[method](...args);
    } catch (e) {
      this.rt.devlog.issue('error', `Custom chat chatAPI.${method} threw: ${String(e)}`);
    }
  }
}

function ChatView({ chat }: { chat: Chat }) {
  const { lines, visible, typing, custom } = useSyncExternalStore(chat.subscribe, chat.getState);
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lines]);

  return (
    <div className={`chat${typing ? ' typing' : ''}`} style={{ display: visible && !custom ? '' : 'none' }}>
      <div className="chat-lines" ref={list}>
        {lines.map((l) => (
          <div className="chat-line" key={l.id} dangerouslySetInnerHTML={{ __html: l.html }} />
        ))}
      </div>
      <input
        className="chat-input"
        ref={(el) => {
          chat.input = el;
        }}
        maxLength={256}
        placeholder="Say something, or /command"
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            const text = e.currentTarget.value;
            chat.close();
            chat.submit(text);
            e.preventDefault();
          } else if (e.key === 'Escape') {
            chat.close();
            e.preventDefault();
          }
        }}
        onBlur={() => {
          if (chat.typing)
            chat.close();
        }}
      />
    </div>
  );
}
