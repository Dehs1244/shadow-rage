import { useState } from 'react';
import { preview } from '../../core/devlog';
import { type ClientEntity, ClientPlayer } from '../../mp/entities';
import { useRefresh, useRuntime } from '../context';

const MAX_ROWS = 200;

export function EntitiesTab() {
  const rt = useRuntime();
  useRefresh();
  const [showColshapes, setShowColshapes] = useState(rt.scene.debugVisible);

  const pools: Array<[string, ClientEntity[]]> = [
    ['Players', rt.players.toArray()],
    ['Vehicles', rt.vehicles.toArray()],
    ['Objects', rt.objects.toArray()],
    ['Peds', rt.peds.toArray()],
    ['Markers', rt.markers.toArray()],
    ['Blips', rt.blips.toArray()],
    ['Labels', rt.labels.toArray()],
    ['Checkpoints', rt.checkpoints.toArray()],
    ['Client colshapes', rt.colshapes.toArray()],
  ];

  const empty = pools.every(([, list]) => !list.length) && !rt.debugColshapes.length && !rt.ownVars.size;
  return (
    <>
      <div className="dt-bar">
        <label className="dt-check">
          <input
            type="checkbox"
            checked={showColshapes}
            onChange={(e) => {
              rt.scene.debugVisible = e.target.checked;
              setShowColshapes(e.target.checked);
            }}
          />{' '}
          show server colshapes
        </label>
      </div>
      <div className="dt-list">
        {empty && <div className="dt-empty">Nothing streamed in</div>}

        {pools.map(([title, list]) =>
          list.length ? (
            <Section key={title} title={title} count={list.length}>
              {list.slice(0, MAX_ROWS).map((e) => (
                <EntityRow key={`${e.type}-${e.id}`} entity={e} isYou={e === rt.local} />
              ))}
            </Section>
          ) : null,
        )}

        {rt.debugColshapes.length > 0 && (
          <Section title="Server colshapes" count={rt.debugColshapes.length}>
            {rt.debugColshapes.slice(0, MAX_ROWS).map((c) => (
              <div className="dt-ent" key={c.id}>
                <b>colshape#{c.id}</b> {c.shape.kind} * dim {c.dimension}
                <Props value={c.shape} max={200} />
              </div>
            ))}
          </Section>
        )}

        {rt.ownVars.size > 0 && (
          <Section title="Own variables (setOwnVariable)">
            <div className="dt-ent">
              <Props value={Object.fromEntries(rt.ownVars)} max={600} />
            </div>
          </Section>
        )}
      </div>
    </>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  const hidden = count !== undefined ? count - MAX_ROWS : 0;
  return (
    <>
      <div className="dt-section">
        {title} {count !== undefined && <span className="dt-count">{count}</span>}
      </div>
      {children}
      {hidden > 0 && <div className="dt-empty">… and {hidden} more</div>}
    </>
  );
}

function EntityRow({ entity: e, isYou }: { entity: ClientEntity; isYou: boolean }) {
  const p = e._pos;
  const name =
    e instanceof ClientPlayer ? 
              e.name : 
              e.type === 'vehicle' 
              || e.type === 'object' 
              || e.type === 'ped' 
              ? 
              e.modelName : '';

  return (
    <div className="dt-ent">
      <b>
        {e.type}#{e.isLocalOnly ? e.id : e.remoteId}
      </b>
      {e.isLocalOnly && <i> (client)</i>}
      {name && ` ${name}`}
      {isYou && <span className="good"> (you)</span>}
      {` #${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}#, dim ${e._dimension}`}
      {Object.keys(e.props).length > 0 && <Props value={e.props} max={300} />}
      {e.vars.size > 0 && <div className="dt-vars">vars {preview(Object.fromEntries(e.vars), 400)}</div>}
    </div>
  );
}

function Props({ value, max }: { value: unknown; max: number }) {
  return <div className="dt-props">{preview(value, max)}</div>;
}
