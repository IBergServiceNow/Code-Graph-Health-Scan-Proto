import React from 'react';
import { LEdge } from '../model/layout';
import { Selection } from '../types';

interface Props {
  edges: LEdge[];
  selectedId: string | null;
  hotView: boolean;
  dimIds: Set<string>;
  onOpen: (s: Selection) => void;
}

/** Edges are mouse-clickable; keyboard users reach them via the node detail panel / list view. */
function EdgeLayerImpl({ edges, selectedId, hotView, dimIds, onOpen }: Props) {
  return (
    <g className="dg-edges" aria-hidden="true">
      {edges.map(le => {
        const e = le.edge;
        const merged = e.id.indexOf('M:') === 0;
        const cls = ['dg-edge', le.back ? 'dg-edge--back' : '', e.hot && !hotView ? 'dg-edge--hot' : '',
          dimIds.has(e.from) && dimIds.has(e.to) ? 'dg-dim' : '', selectedId === e.id ? 'dg-edge--selected' : '',
          e.user ? 'dg-edge--user' : ''].join(' ');
        const marker = e.hot && !hotView ? 'url(#dg-arrow-hot)' : 'url(#dg-arrow)';
        const click = merged ? undefined : () => onOpen({ type: 'edge', id: e.id });
        return (
          <g key={e.id} className={cls} onClick={click}>
            <path className="dg-edge-hit" d={le.path} />
            <path className="dg-edge-line" d={le.path} markerEnd={marker} strokeDasharray={e.user ? '6 3' : undefined} />
            <text className="dg-edge-label" x={le.lx} y={le.ly} textAnchor={le.back ? 'start' : 'middle'}>{e.label}</text>
          </g>
        );
      })}
    </g>
  );
}

export const EdgeLayer = React.memo(EdgeLayerImpl);
