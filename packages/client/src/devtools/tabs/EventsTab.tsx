import { useRef } from 'react';
import { useRefresh, useRuntime } from '../context';
import { clock } from '../clock'; 

const DIR_CLASS: Record<string, string> = {
  'C -> S': 'dir-cs',
  'S -> C': 'dir-sc',
  'CEF -> C': 'dir-cef',
  'C -> CEF': 'dir-cef',
  local: 'dir-local',
  proc: 'dir-proc',
};

export interface EventsView {
  filter: string;
  paused: boolean;
}

export function EventsTab({ view, onViewChange }: { view: EventsView; onViewChange: (v: EventsView) => void }) {
  const rt = useRuntime();
  useRefresh();

  const { events } = rt.devlog;
  const frozen = useRef<typeof events | null>(null);
  if (!view.paused) 
    frozen.current = null;
  else if (!frozen.current) 
    frozen.current = events.slice();

  const f = view.filter.toLowerCase();
  const rows = (frozen.current ?? events)
    .filter((e) => !f || e.name.toLowerCase().includes(f) || e.dir.toLowerCase().includes(f))
    .slice(-300)
    .reverse();

  return (
    <>
      <div className="dt-bar">
        <input
          placeholder="filter by name..."
          value={view.filter}
          onChange={(e) => onViewChange({ ...view, filter: e.target.value })}
        />

        <button className="dt-btn" onClick={() => onViewChange({ ...view, paused: !view.paused })}>
          {view.paused ? 'Resume' : 'Pause'}
        </button>
        <button className="dt-btn" onClick={() => (events.length = 0)}>
          Clear
        </button>
        
      </div>
      <div className="dt-list">
        {rows.length === 0 && <div className="dt-empty">No events yet</div>}
        {rows.map((e, i) => (
          <div className="dt-row" key={`${e.time}-${i}`}>
            <span className="dt-time">{clock(e.time)}</span>
            <span className={`dt-dir ${DIR_CLASS[e.dir] ?? ''}`}>{e.dir}</span>
            <span className="dt-name">{e.name}</span>
            <span className="dt-args">{e.args}</span>
          </div>
        ))}
      </div>
    </>
  );
}
