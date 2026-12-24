import { useEffect } from 'react';
import { useRefresh, useRuntime } from '../context';

import { clock } from '../clock'; 

export function IssuesTab() {
  const rt = useRuntime();
  useRefresh();

  const { issues } = rt.devlog;
  useEffect(() => {
    rt.devlog.unseenIssues = 0;
  });

  return (
    <>
      <div className="dt-bar">
        <span className="dt-note">Script errors and server hints (from RAGE MP).</span>
        <button className="dt-btn" onClick={() => (issues.length = 0)}>
          Clear
        </button>
      </div>

      <div className="dt-list">
        {issues.length === 0 && <div className="dt-empty">Great! No issues 🎉</div>}
        
        {[...issues].reverse().map((i, n) => (
          <div className={`dt-issue ${i.level}`} key={`${i.time}-${n}`}>
            <span className="dt-time">{clock(i.time)}</span>
            {i.count > 1 && <span className="dt-count">×{i.count}</span>}
            <span>{i.text}</span>
          </div>
        ))}
      </div>
    </>
  );
}
