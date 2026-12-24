import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Runtime } from '../mp/runtime';
import type { RefreshStore } from './store';

export type DevtoolsContextType = { rt: Runtime, store: RefreshStore };

export const DevtoolsContext = createContext<DevtoolsContextType | null>(null);

export function useRuntime(): Runtime {
  const ctx = useContext(DevtoolsContext);
  if (!ctx)
    throw new Error('useRuntime() outside the devtools panel');

  return ctx.rt;
}

export function useRefresh(): number {
  const ctx = useContext(DevtoolsContext);
  if (!ctx) 
    throw new Error('useRefresh() outside the devtools panel');

  return useSyncExternalStore(ctx.store.subscribe, ctx.store.getSnapshot);
}
