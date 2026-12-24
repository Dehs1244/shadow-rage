import { useRefresh, useRuntime } from '../context';

export function NativesTab() {
  const rt = useRuntime();
  useRefresh();
  const natives = [...rt.devlog.natives.entries()]
    .sort((a, b) => b[1].count - a[1].count).slice(0, 200);

  return (
    <>
      <div className="dt-note pad">
        Every mp.game.* call. "stub" natives do nothing and return 0 check them if a feature behaves oddly.
      </div>
      {natives.length === 0 ? (
        <div className="dt-empty">No native calls yet</div>
      ) : (
        <table className="dt-table">
          <tbody>
            <tr>
              <th />
              <th>native</th>
              <th>calls</th>
              <th>last args</th>
            </tr>
            {natives.map(([name, s]) => (
              <tr key={name}>
                <td className={s.emulated ? 'good' : 'stub'}>{s.emulated ? 'emulated' : 'stub'}</td>
                <td>{name}</td>
                <td className="num">{s.count}</td>
                <td className="dt-args">{s.lastArgs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
