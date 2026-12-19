import { WS_PATH, type C2S, type S2C } from '@shadow-rage/shared';

export class Net {
  private ws: WebSocket;
  private queue: string[] = [];
  private handler: (msg: S2C) => void = () => {};

  closedByKick = false;

  constructor(onClose: (net: Net) => void) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';

    this.ws = new WebSocket(`${proto}://${location.host}${WS_PATH}`);
    this.ws.onopen = () => {
      for (const m of this.queue) this.ws.send(m);
      this.queue = [];
    };
    
    this.ws.onmessage = (e) => {
      let msg: S2C;
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      this.handler(msg);
    };
    this.ws.onclose = () => onClose(this);
  }

  onMessage(fn: (msg: S2C) => void): void {
    this.handler = fn;
  }

  send(msg: C2S): void {
    const s = JSON.stringify(msg);

    if (this.ws.readyState === WebSocket.OPEN) { 
      this.ws.send(s);
    }
    else if (this.ws.readyState === WebSocket.CONNECTING) { 
      this.queue.push(s);
    }
  }
}
