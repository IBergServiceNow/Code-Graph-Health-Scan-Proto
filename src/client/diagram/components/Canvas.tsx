import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layout } from '../model/layout';
import { Selection } from '../types';
import { NodeShape } from './NodeShape';
import { EdgeLayer } from './EdgeLayer';
import { typeInfo } from '../model/artefactTypes';
import { truncate } from '../model/constants';

export interface ZoomCommand { type: 'in' | 'out' | 'fit'; n: number; }

interface Props {
  layout: Layout;
  command: ZoomCommand;
  selectedId: string | null;
  showRuntime: boolean;
  showBrs: boolean;
  hotView: boolean;
  onOpen: (s: Selection) => void;
}

const clamp = (k: number) => Math.min(2.5, Math.max(0.15, k));

export function Canvas({ layout, command, selectedId, showRuntime, showBrs, hotView, onOpen }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [t, setT] = useState({ x: 0, y: 0, k: 1 });
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  const fit = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const k = clamp(Math.min(r.width / layout.width, r.height / layout.height, 1.2));
    setT({ k, x: (r.width - layout.width * k) / 2, y: Math.max(8, (r.height - layout.height * k) / 2) });
  }, [layout]);

  const zoomAt = useCallback((cx: number, cy: number, f: number) => {
    setT(p => {
      const k = clamp(p.k * f);
      return { k, x: cx - (cx - p.x) * (k / p.k), y: cy - (cy - p.y) * (k / p.k) };
    });
  }, []);

  useEffect(() => { fit(); }, [fit]);

  useEffect(() => {
    if (!command.n) return;
    const el = wrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (command.type === 'fit') fit();
    else zoomAt(r.width / 2, r.height / 2, command.type === 'in' ? 1.2 : 1 / 1.2);
  }, [command]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.1 : 1 / 1.1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as Element).getAttribute('data-bg') !== 'true') return;
    drag.current = { px: e.clientX, py: e.clientY, x: t.x, y: t.y };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setT(p => ({ ...p, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }));
  };
  const onUp = () => { drag.current = null; };

  const dimIds = useMemo(() => new Set(layout.nodes.filter(n => n.node.dim).map(n => n.node.id)), [layout]);

  return (
    <div className="dg-canvas" ref={wrapRef}>
      <svg className="dg-svg" role="group" aria-label="Code graph diagram. Use Tab to move between nodes, Enter to open details."
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <defs>
          <marker id="dg-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path className="dg-arrowhead" d="M0,0 L10,5 L0,10 z" />
          </marker>
          <marker id="dg-arrow-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path className="dg-arrowhead dg-arrowhead--hot" d="M0,0 L10,5 L0,10 z" />
          </marker>
        </defs>
        <rect className="dg-bg" data-bg="true" x={0} y={0} width="100%" height="100%" />
        <g transform={`translate(${t.x},${t.y}) scale(${t.k})`}>
          <g aria-hidden="true">
            {layout.groups.map(g => {
              const t = typeInfo(g.artType) || typeInfo('other');
              const head = t ? `${t.label} \u00B7 ${g.label}` : g.label;
              return (
                <g key={g.id} className={t ? t.cls : ''}>
                  <rect className="dg-group" x={g.x} y={g.y} width={g.w} height={g.h} rx={6} />
                  {t ? (
                    <g>
                      <rect className="dg-chip-svg" x={g.x + 5} y={g.y + 4} width={22} height={13} rx={3} />
                      <text className="dg-chip-svg-text" x={g.x + 16} y={g.y + 13.5} textAnchor="middle">{t.short}</text>
                    </g>
                  ) : null}
                  <text className="dg-group-label" x={g.x + 32} y={g.y + 14}>{truncate(head, Math.max(6, Math.floor((g.w - 38) / 6)))}</text>
                </g>
              );
            })}
          </g>
          <EdgeLayer edges={layout.edges} selectedId={selectedId} hotView={hotView} dimIds={dimIds} onOpen={onOpen} />
          {layout.nodes.map(ln => (
            <NodeShape key={ln.node.id} ln={ln} selectedId={selectedId} showRuntime={showRuntime}
              showBrs={showBrs} hotView={hotView} onOpen={onOpen} />
          ))}
        </g>
      </svg>
    </div>
  );
}
