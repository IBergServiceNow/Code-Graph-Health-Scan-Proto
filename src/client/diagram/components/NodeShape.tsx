import React from 'react';
import { LNode } from '../model/layout';
import { kindLabel, runtimeText, SEV_SHORT, truncate } from '../model/constants';
import { Selection } from '../types';
import { TriggerShape } from './TriggerShape';
import { typeInfo } from '../model/artefactTypes';

interface Props {
  ln: LNode;
  selectedId: string | null;
  showRuntime: boolean;
  showBrs: boolean;
  hotView: boolean;
  onOpen: (s: Selection) => void;
}

const TAGS: Record<string, string> = {
  boundary: 'BOUNDARY', unresolved: '?', external: 'EXTERNAL', skipped: 'SKIPPED', no_access: 'NO ACCESS', artefact: 'ARTEFACT'
};

function outline(kind: string, x: number, y: number, w: number, h: number) {
  if (kind === 'unresolved') {
    const i = 14;
    const pts = `${x + i},${y} ${x + w - i},${y} ${x + w},${y + h / 2} ${x + w - i},${y + h} ${x + i},${y + h} ${x},${y + h / 2}`;
    return <polygon className="dg-shape dg-shape--unresolved" points={pts} />;
  }
  const rx = kind === 'external' ? h / 2 : kind === 'boundary' ? 0 : kind === 'artefact' ? 4 : 8;
  const mod = kind === 'boundary' ? ' dg-shape--boundary' : kind === 'skipped' || kind === 'no_access' ? ' dg-shape--dotted' : kind === 'artefact' ? ' dg-shape--artefact' : '';
  return <rect className={'dg-shape' + mod} x={x} y={y} width={w} height={h} rx={rx} />;
}

export function ariaFor(ln: LNode): string {
  const n = ln.node;
  const parts = [`${kindLabel(n.kind)}: ${n.label}`];
  const t = typeInfo(n.artType);
  if (t) parts.push(`type ${t.label}`);
  if (n.entry) parts.push('entry point');
  if (n.userAdded) parts.push('added by user');
  if (n.severity) parts.push(`severity ${n.severity}`);
  if (n.findings) parts.push(`${n.findings} finding${n.findings === 1 ? '' : 's'}`);
  if (n.memberCount) parts.push(`${n.memberCount} functions`);
  if (n.triggers.length) parts.push(`${n.triggers.length} trigger point${n.triggers.length === 1 ? '' : 's'}`);
  return parts.join(', ');
}

function NodeShapeImpl({ ln, selectedId, showRuntime, showBrs, hotView, onOpen }: Props) {
  const { node: n, x, y, w, h } = ln;
  const sel: Selection = { type: 'node', id: n.id };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(sel); }
  };
  const tag = TAGS[n.kind] || (n.entry ? 'ENTRY' : '');
  const t = typeInfo(n.artType);
  const isArt = n.kind === 'artefact';
  const stripe = 0; // type stripe removed at user request; type shows on the group header, artefacts view, panel and list
  const pad = (n.severity ? 14 : 10) + stripe;
  const rt = showRuntime ? runtimeText(n.runtime) : '';
  const maxChars = Math.floor((w - pad - 60) / 7);
  const cls = ['dg-node', t ? 'dg-typed ' + t.cls : '', n.entry ? 'dg-node--entry' : '', n.dim ? 'dg-dim' : '',
    hotView || !n.hot ? '' : 'dg-node--hot', selectedId === n.id ? 'dg-node--selected' : ''].join(' ');
  const sub = isArt ? `${n.sub ? n.sub + ' \u00B7 ' : ''}${n.memberCount || 0} fn \u00B7 ${n.findings} findings` : n.sub;
  const label = isArt && t ? `${t.short} \u00B7 ${n.label}` : n.label;
  return (
    <g>
      <g className={cls} tabIndex={0} role="button" aria-label={ariaFor(ln)} data-sel={n.id}
        onClick={() => onOpen(sel)} onKeyDown={onKey}>
        <title>{ariaFor(ln)}</title>
        <rect className="dg-focus" x={x - 5} y={y - 5} width={w + 10} height={h + 10} rx={10} />
        {outline(n.kind, x, y, w, h)}
        {n.severity && <rect className={`dg-accent dg-accent--${n.severity}`} x={x + 1 + stripe} y={y + 1} width={6} height={h - 2} rx={2} />}
        {(tag || n.userAdded) && (
          <text className="dg-tag" x={x + w - 8} y={y + 14} textAnchor="end">
            {tag}
            {n.userAdded ? <tspan className="dg-tag--user">{`${tag ? ' \u00B7 ' : ''}added`}</tspan> : null}
          </text>
        )}
        <text className="dg-label" x={x + pad} y={y + 20}>{truncate(label, Math.max(8, maxChars))}</text>
        <text className="dg-sub" x={x + pad} y={y + 36}>{truncate(sub, Math.floor((w - pad - 8) / 6.2))}</text>
        {n.severity && (
          <g>
            <rect className={`dg-badge dg-badge--${n.severity}`} x={x + w - 48} y={y + h - 20} width={40} height={14} rx={3} />
            <text className="dg-badge-text" x={x + w - 28} y={y + h - 9.5} textAnchor="middle">{SEV_SHORT[n.severity]}</text>
          </g>
        )}
        {rt && <text className="dg-runtime" x={x + pad} y={y + 52}>{rt}</text>}
      </g>
      {ln.triggers.map((t, i) => (
        <TriggerShape key={t.trigger ? t.trigger.id : 'more' + i} lt={t} showBrs={showBrs} showRuntime={showRuntime}
          dim={n.dim} selected={!!t.trigger && selectedId === t.trigger.id} onOpen={onOpen} />
      ))}
    </g>
  );
}

export const NodeShape = React.memo(NodeShapeImpl);
