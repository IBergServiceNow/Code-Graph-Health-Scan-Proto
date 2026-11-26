import React from 'react';
import { HighlightedValue } from '@servicenow/react-components/HighlightedValue';
import { TextLink } from '@servicenow/react-components/TextLink';
import { GraphData } from '../types';
import { text } from '../../utils/fields';

function Count({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="dg-count">
      <dt>{label}</dt>
      <dd>{text(value ?? 0)}</dd>
    </div>
  );
}

export function Header({ data }: { data: GraphData }) {
  const { request: rq, run, report, stats } = data;
  const f = stats.findings || { high: 0, medium: 0, low: 0, info: 0 };
  return (
    <header className="dg-header">
      <div className="dg-header__title">
        <h1 className="dg-h1">
          {text(rq.number)}
          {rq.artefact_name ? <span className="dg-h1__sub">{` \u2014 ${rq.artefact_name}`}</span> : null}
        </h1>
        {report && report.link ? (
          <TextLink label={`Open report v${text(report.version)}`} href={report.link} />
        ) : null}
      </div>
      <p className="dg-meta">
        {run ? (
          <>
            {`Run ${text(run.run_number)} \u00B7 `}
            <HighlightedValue label={text(run.status || 'unknown')} color={run.status === 'complete' || run.status === 'completed' ? 'positive' : run.truncated_reason ? 'warning' : 'info'} />
            {run.truncated_reason ? <span className="dg-meta__note">{` Truncated: ${run.truncated_reason}`}</span> : null}
          </>
        ) : (
          'No analysis run yet'
        )}
        {data.source === 'report_snapshot' ? (
          <span className="dg-meta__note">{' \u00B7 Shown from the frozen report snapshot (run data no longer available).'}</span>
        ) : null}
      </p>
      <dl className="dg-counts" aria-label="Graph statistics">
        <Count label="Artefacts" value={stats.artefacts} />
        <Count label="Functions" value={stats.functions} />
        <Count label="Jumps" value={stats.jumps} />
        <Count label="Trigger points" value={stats.trigger_points} />
        <Count label="High" value={f.high} />
        <Count label="Medium" value={f.medium} />
        <Count label="Low" value={f.low} />
        <Count label="Confirmed" value={stats.confirmed} />
      </dl>
    </header>
  );
}
