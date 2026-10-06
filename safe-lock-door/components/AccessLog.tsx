'use client';

import { LogEntry } from '@/lib/lock';

interface Props {
  entries: LogEntry[];
  onClear: () => void;
}

function toCsv(entries: LogEntry[]) {
  const head = ['time', 'result', 'agent_id', 'codename', 'word_length', 'min_confidence', 'unclear_signs', 'reason'];
  const rows = entries.map((e) =>
    [e.time, e.result, e.agentId, e.codename, e.wordLength, e.minConfidence ?? '', e.unclearSigns, e.reason]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`)
      .join(','),
  );
  return [head.join(','), ...rows].join('\n');
}

export default function AccessLog({ entries, onClear }: Props) {
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(entries)], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'access_log.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="card log-card">
      <div className="log-head">
        <div>
          <p className="eyebrow">Access log</p>
          <p className="muted small">{entries.length} entries · letters are never recorded</p>
        </div>
        <div className="log-actions">
          <button className="btn ghost" onClick={download} disabled={!entries.length}>Export CSV</button>
          <button className="btn ghost" onClick={onClear} disabled={!entries.length}>Clear</button>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Result</th>
              <th>Agent</th>
              <th>Length</th>
              <th>Min conf.</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 && (
              <tr>
                <td colSpan={6} className="muted empty">No attempts yet</td>
              </tr>
            )}
            {[...entries].reverse().map((e, i) => (
              <tr key={`${e.time}-${i}`}>
                <td className="mono">{new Date(e.time).toLocaleTimeString()}</td>
                <td><span className={`pill ${e.result.toLowerCase()}`}>{e.result}</span></td>
                <td>{e.agentId ? `${e.codename} · ${e.agentId}` : '—'}</td>
                <td className="mono">{e.result === 'GRANTED' || e.result === 'DENIED' ? '•'.repeat(e.wordLength) || '0' : ''}</td>
                <td className="mono">{e.minConfidence != null ? `${Math.round(e.minConfidence * 100)}%` : '—'}</td>
                <td>{e.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
