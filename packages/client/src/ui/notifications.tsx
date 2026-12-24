import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { gtaToHtml } from '../utils/htmlutils';

const MAX_SHOWN = 5;
const FADE_AFTER_MS = 5500;
const REMOVE_AFTER_MS = 6000;

interface Notification {
  id: number;
  html: string;
  fading: boolean;
}

export class Notifications {
  private items: Notification[] = [];
  private listeners = new Set<() => void>();
  private nextId = 0;

  constructor(container: HTMLElement) {
    const mount = document.createElement('div');
    container.appendChild(mount);
    createRoot(mount).render(<NotificationsView feed={this} />);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getItems = () => this.items;

  push(text: string): void {
    const id = this.nextId++;
    this.update([...this.items, { id, html: gtaToHtml(text), fading: false }].slice(-MAX_SHOWN));
    setTimeout(() => this.update(this.items.map((n) => (n.id === id ? { ...n, fading: true } : n))), FADE_AFTER_MS);
    setTimeout(() => this.update(this.items.filter((n) => n.id !== id)), REMOVE_AFTER_MS);
  }

  private update(items: Notification[]): void {
    this.items = items;
    this.listeners.forEach((l) => l());
  }
}

function NotificationsView({ feed }: { feed: Notifications }) {
  const items = useSyncExternalStore(feed.subscribe, feed.getItems);
  return (
    <div className="notifications">
      {items.map((n) => (
        <div key={n.id} className={`notification${n.fading ? ' fade' : ''}`} dangerouslySetInnerHTML={{ __html: n.html }} />
      ))}
    </div>
  );
}
