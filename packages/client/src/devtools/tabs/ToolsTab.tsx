import { Vector3 } from '@shadow-rage/shared';
import { useState } from 'react';
import { useRefresh, useRuntime } from '../context';
import { convertToNumber } from '../../core/parser';

export function ToolsTab() {
  return (
    <>
      <WorldMap />
      <FireEvent />
      <LocalPlayer />
      <ModelPreviews />

      
      {/* just example how to use some forms: 
      <div className="dt-form">
        <div className="dt-section"></div>
        <div className="dt-note">
        </div>
      </div> 
      */}
    </>
  );
}

function WorldMap() {
  useRefresh();
  const { scene, local } = useRuntime();
  const { maps } = scene;
  const { available, active, loading, error } = maps;
  const disabled = loading || !local || !!local.vehicle;
  const chunks = maps.currentMap?.chunks;

  if (!available.length) {
    return <div className="dt-note">{error || 'Optional 3D map.'}</div>;
  }

  return (
    <div className="dt-form">
      <div className="dt-section">World map</div>
      <div className="dt-inline" style={{ flexWrap: 'wrap' }}>
        <button className="dt-btn" disabled={!active || loading} onClick={() => void maps.switchAsync('default')}>Default</button>
        {available.map(map => (
          <button key={map.id} className="dt-btn" disabled={disabled || active?.definition.id === map.id}
            onClick={() => void maps.switchAsync(map.id)}>
            {map.title}
          </button>
        ))}
      </div>

      <div className="dt-note" role="status">
        {loading ? 'Loading map...' : active?.definition.title ?? 'Default map'}
        {!loading && chunks && ` | ${chunks.loaded} / ${chunks.total} chunks loaded | ${chunks.pending} pending`}
      </div>

      {available.map(map => {
        const destinations = Object.entries(map.destinations ?? {});
        if (!destinations.length) 
          return null;

        return (
          <div key={map.id}>
            <div className="dt-section">Visit in {map.title}</div>
            <div className="dt-inline" style={{ flexWrap: 'wrap' }}>
              {destinations.map(([name, pos]) => (
                <button key={name} className="dt-btn" disabled={disabled}
                  onClick={() => void maps.switchAsync(map.id, new Vector3(...pos))}>
                  {name}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {active && <button className="dt-btn" disabled={disabled} onClick={() => maps.leave(true)}>
        Return to default map
      </button>}
      
      <div className="dt-note">{error || (local?.vehicle ? 'Exit the vehicle to visit a location.' :
        'Switch maps in place. ' + (active?.definition.note ?? ''))}</div>
    </div>
  );
}

function FireEvent() {
  const rt = useRuntime();
  const [target, setTarget] = useState<'local' | 'remote' | 'cef'>('local');
  const [name, setName] = useState('');
  const [args, setArgs] = useState('');

  const fire = () => {
    const event = name.trim();
    const list = parseArgs(args.trim(), (msg) => rt.devlog.issue('warn', `Devtools: args are not valid JSON (${msg})`));
    if (!event || !list) return;
    if (target === 'local') rt.events.call(event, ...list);
    else if (target === 'remote') rt.events.callRemote(event, ...list);
    else for (const b of rt.browsers.toArray()) b.call(event, ...list);
  };

  return (
    <div className="dt-form">
      <div className="dt-section">Fire an event</div>
      <select value={target} onChange={(e) => setTarget(e.target.value as typeof target)}>
        <option value="local">Client event (mp.events.call)</option>
        <option value="remote">Server event (mp.events.callRemote)</option>
        <option value="cef">CEF event (browser.call on every browser)</option>
      </select>
      <input placeholder="event name" value={name} onChange={(e) => setName(e.target.value)} />
      <input placeholder='args as JSON array, e.g. [1, "text", true]' value={args} onChange={(e) => setArgs(e.target.value)} />
      <button className="dt-btn" onClick={fire}>
        Fire
      </button>
    </div>
  );
}

function parseArgs(raw: string, onError: (msg: string) => void): unknown[] | null {
  if (!raw) 
    return [];

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (e) {
    onError(String(e));
    return null;
  }
}

function LocalPlayer() {
  const rt = useRuntime();
  const [pos, setPos] = useState({ x: '', y: '', z: '' });

  const teleport = () => {
    const lp = rt.local;
    if (!lp) 
      return;

    lp.position = new Vector3(convertToNumber(pos.x, lp._pos.x), convertToNumber(pos.y, lp._pos.y), convertToNumber(pos.z, lp._pos.z));
  };

  const copyPosition = () => {
    const p = rt.local?._pos;
    if (!p) 
      return;

    const text = `new mp.Vector3(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
    
    void navigator.clipboard?.writeText(text);

    rt.notifications.push(`Copied: ~y~${text}`);
  };

  return (
    <div className="dt-form">
      <div className="dt-section">Local player</div>
      <div className="dt-inline">
        {(['x', 'y', 'z'] as const).map((axis) => (
          <input key={axis} placeholder={axis} value={pos[axis]} onChange={(e) => setPos({ ...pos, [axis]: e.target.value })} />
        ))}

        <button className="dt-btn" onClick={teleport}>
          Teleport
        </button>
      </div>
      <div className="dt-inline">
        <button className="dt-btn" onClick={() => rt.localDied(0, null)}>
          Kill me
        </button>
        <button className="dt-btn" onClick={() => rt.setCursor(false, !rt.cursorVisible)}>
          Toggle cursor
        </button>
        <button className="dt-btn" onClick={copyPosition}>
          Copy position
        </button>
      </div>
    </div>
  );
}

function ModelPreviews() {
  const thumbs = useRuntime().scene.thumbs;
  const [enabled, setEnabled] = useState(thumbs.settings.enabled);
  const [template, setTemplate] = useState(thumbs.settings.template);

  const apply = () => {
    const t = template.trim();
    if (t.includes('{name}')) 
      thumbs.setEnabled(enabled, t);
    else 
      setTemplate(thumbs.settings.template);
  };

  return (
    <div className="dt-form">
      <div className="dt-section">Model previews (optional)</div>
      <div className="dt-inline">
        <label className="dt-check">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => {
              setEnabled(e.target.checked);
              thumbs.setEnabled(e.target.checked);
            }}
          />{' '}
          Show 2D preview sprites for peds, objects and vehicles.
        </label>
      </div>
      <div className="dt-inline">
        <input placeholder="URL template with {kind} and {name}" value={template} onChange={(e) => setTemplate(e.target.value)} />
        <button className="dt-btn" onClick={apply}>
          Apply
        </button>
      </div>
      <div className="dt-note">
        Images load on demand CDN, only for models near you, from the template above (default using gtahash.com thumbnails). Use your own folder for anything beyond local testing. Shown only when the model name is known (created via <code>mp.joaat('name')</code>).
      </div>
    </div>
  );
}
