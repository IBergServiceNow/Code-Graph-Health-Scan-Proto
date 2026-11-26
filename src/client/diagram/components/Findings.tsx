import React from 'react';
import { HighlightedValue } from '@servicenow/react-components/HighlightedValue';
import { GFinding } from '../types';
import { SEV_COLOR, SEV_SHORT } from '../model/constants';
import { text } from '../../utils/fields';

export function SeverityBadge({ severity }: { severity: string }) {
  const sev = (severity || 'info') as keyof typeof SEV_SHORT;
  return <HighlightedValue label={SEV_SHORT[sev] || text(severity).toUpperCase()} color={SEV_COLOR[sev] || 'info'} />;
}

export function Code({ code }: { code: string | undefined | null }) {
  if (!code) return null;
  return <pre className="dg-code"><code>{text(code)}</code></pre>;
}

export function FindingList({ findings }: { findings: GFinding[] }) {
  if (!findings.length) return <p className="dg-muted">No findings.</p>;
  return (
    <ul className="dg-findings">
      {findings.map(f => (
        <li key={f.id} className="dg-finding">
          <div className="dg-finding__head">
            <SeverityBadge severity={f.severity} />
            <strong>{text(f.rule_name || f.rule_id)}</strong>
            {f.line ? <span className="dg-muted">{` line ${f.line}`}</span> : null}
            {f.ignored ? <span className="dg-muted">{' (ignored)'}</span> : null}
          </div>
          {f.problem ? <p><span className="dg-k">Problem: </span>{text(f.problem)}</p> : null}
          {f.impact ? <p><span className="dg-k">Impact: </span>{text(f.impact)}</p> : null}
          {f.improvement ? <p><span className="dg-k">Improvement: </span>{text(f.improvement)}</p> : null}
          {f.runtime_status ? <p><span className="dg-k">Runtime: </span>{text(f.runtime_status)}</p> : null}
          <Code code={f.code} />
        </li>
      ))}
    </ul>
  );
}

export function Facts({ rows }: { rows: Array<[string, unknown]> }) {
  return (
    <dl className="dg-facts">
      {rows.filter(r => r[1] !== undefined && r[1] !== null && r[1] !== '').map(([k, v]) => (
        <div key={k} className="dg-fact">
          <dt>{k}</dt>
          <dd>{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : text(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
