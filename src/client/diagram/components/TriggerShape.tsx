import React from 'react';
import { LTrigger } from '../model/layout';
import { brCount, runtimeText, truncate } from '../model/constants';
import { Selection } from '../types';

interface Props {
  lt: LTrigger;
  showBrs: boolean;
  showRuntime: boolean;
  dim: boolean;
  selected: boolean;
  onOpen: (s: Selection) => void;
}

/** Parallelogram attached under its node. Collapsed "+N more" entry is not interactive. */
export function TriggerShape({ lt, showBrs, showRuntime, dim, selected, onOpen }: Props) {
  const { x, y, w, h, trigger: t } = lt;
  const sk = 8;
  const pts = `${x + sk},${y} ${x + w},${y} ${x + w - sk},${y + h} ${x},${y + h}`;
  if (!t) {
    return (
      <g className={'dg-trigger dg-trigger--more' + (dim ? ' dg-dim' : '')}>
        <polygon className="dg-trigger-shape" points={pts} />
        <text className="dg-trigger-text" x={x + 14} y={y + 15}>{`+${lt.more} more trigger points (see details)`}</text>
      </g>
    );
  }
  const parts = [`${t.operation} ${t.table}`];
  if (t.in_loop) parts.push('in loop');
  if (t.suppressed) parts.push('suppressed');
  if (showBrs) parts.push(`${brCount(t)} BRs (not analysed)`);
  const rt = showRuntime ? runtimeText(t.runtime) : '';
  if (rt) parts.push(rt);
  const full = parts.join(' \u00B7 ');
  const aria = `Trigger point: ${full}`;
  const sel: Selection = { type: 'trigger', id: t.id };
  return (
    <g className={'dg-trigger' + (dim ? ' dg-dim' : '') + (selected ? ' dg-node--selected' : '')}
      tabIndex={0} role="button" aria-label={aria}
      onClick={e => { e.stopPropagation(); onOpen(sel); }}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(sel); } }}>
      <title>{aria}</title>
      <rect className="dg-focus" x={x - 3} y={y - 3} width={w + 6} height={h + 6} rx={4} />
      <polygon className={'dg-trigger-shape' + (t.in_loop ? ' dg-trigger-shape--loop' : '')} points={pts} />
      <text className="dg-trigger-text" x={x + 14} y={y + 15}>{truncate(full, Math.floor((w - 24) / 5.6))}</text>
    </g>
  );
}
