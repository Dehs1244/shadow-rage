export class RefreshStore {
  private listeners = new Set<() => void>();
  private _tick = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): number => 
    this._tick;

  refresh(): void {
    this._tick++;
    for (const listener of this.listeners) {
      listener();
    };
  }
}
