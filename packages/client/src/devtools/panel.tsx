import './devtools.css';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Runtime } from '../mp/runtime';
import { DevtoolsContext, useRefresh, useRuntime } from './context';
import { RefreshStore } from './store';
import { EntitiesTab } from './tabs/EntitiesTab';
import { EventsTab, type EventsView } from './tabs/EventsTab';
import { IssuesTab } from './tabs/IssuesTab';
import { NativesTab } from './tabs/NativesTab';
import { ToolsTab } from './tabs/ToolsTab';
import { clockNicefy } from './clock';

const REFRESH_MS = 250;

const TABS = [
  'Events', 
  'Issues', 
  'Entities', 
  'Natives', 
  'Tools'
] as const;

type Tab = (typeof TABS)[number];

export class Devtools {
  private _store = new RefreshStore();
  private _visible = true;
  private _lastRefresh = 0;

  constructor(
    private rt: Runtime,
    private root: HTMLElement,
  ) {
    createRoot(root).render(
      <DevtoolsContext.Provider value={{ rt, store: this._store }}>
        <Panel />
      </DevtoolsContext.Provider>,
    );
  }

  toggle(): void {
    this._visible = !this._visible;
    this.root.classList.toggle('hidden', !this._visible);
    document.body.classList.toggle('devtools-open', this._visible);
  }

  frame(): void {
    const now = performance.now();
    if (!this._visible || now - this._lastRefresh < REFRESH_MS) 
      return;

    this._lastRefresh = now;
    this._store.refresh();
  }
}

function Panel() {
  const [tab, setTab] = useState<Tab>('Events');
  const [eventsView, setEventsView] = useState<EventsView>({ filter: '', paused: false });

  return (
    <>
      <div className="dt-header">
        <span className="dt-title">Shadow Rage</span>
        <span className="dt-hint">F8 to hide</span>
      </div>
      <Status />
      <TabBar current={tab} onSelect={setTab} />
      <div className="dt-body">
        <div className="dt-pane">
          {tab === 'Events' && <EventsTab view={eventsView} onViewChange={setEventsView} />}
          {tab === 'Issues' && <IssuesTab />}
          {tab === 'Entities' && <EntitiesTab />}
          {tab === 'Natives' && <NativesTab />}
          {tab === 'Tools' && <ToolsTab />}
        </div>
      </div>
    </>
  );
}

function TabBar({ current, onSelect }: { current: Tab; onSelect: (tab: Tab) => void }) {
  const rt = useRuntime();
  useRefresh();
  const unseen = current === 'Issues' ? 0 : rt.devlog.unseenIssues;
  return (
    <div className="dt-tabs">
      {TABS.map((t) => {
        const alert = t === 'Issues' && unseen > 0;
        return (
          <button
            key={t}
            className={`dt-tab${t === current ? ' active' : ''}${alert ? ' alert' : ''}`}
            onClick={() => onSelect(t)}
          >
            {alert ? `Issues (${unseen})` : t}
          </button>
        );
      })}
    </div>
  );
}

function Status() {
  const rt = useRuntime();

  useRefresh();
  const lp = rt.local;
  if (!lp) { 
    return <div className="dt-status">Connecting...</div>;
  }

  const p = lp._pos;
  const v = lp.vehicle;
  const w = rt.worldState;
  const hhmm = clockNicefy([w.hour, w.minute]);

  return (
    <div className="dt-status">
      <b>{lp.name}</b> #{lp.remoteId}
      <br />
      pos #{p.x.toFixed(1)}, {p.y.toFixed(1)}, {p.z.toFixed(1)}# hdg {lp._heading.toFixed(0)}*
      <br />
      dim {lp._dimension}, hp {lp.health}
      {lp.props.dead ? <span className="bad"> DEAD</span> : null}, armour {lp.armour}
      <br />
      {v ? `in vehicle #${v.remoteId} seat ${lp.clientSeat}` : 'on foot'} | cursor {rt.cursorVisible ? 'on' : 'off'}
      {rt.cursorFreeze ? ' (frozen)' : ''}
      <br />
      {rt.scriptsLoaded ? 'scripts loaded' : <span className="bad">scripts loading...</span>} {">"} {hhmm} {w.weather}
    </div>
  );
}
