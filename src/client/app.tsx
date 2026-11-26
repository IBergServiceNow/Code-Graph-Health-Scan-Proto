import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader } from '@servicenow/react-components/Loader';
import { Alert } from '@servicenow/react-components/Alert';
import { GNode, GraphData, Options, Selection } from './diagram/types';
import { fetchGraph, isSysId } from './diagram/services/graphService';
import { readUrl, setTitle, writeUrl } from './diagram/urlState';
import { buildGraph } from './diagram/model/viewModel';
import { computeLayout } from './diagram/model/layout';
import { indexGraph } from './diagram/model/indexer';
import { typesPresent } from './diagram/model/artefactTypes';
import { Header } from './diagram/components/Header';
import { Toolbar } from './diagram/components/Toolbar';
import { Canvas, ZoomCommand } from './diagram/components/Canvas';
import { DetailPanel } from './diagram/components/DetailPanel';
import { ListView } from './diagram/components/ListView';
import { EmptyState } from './diagram/components/EmptyState';

const TITLE = 'Code Graph Health Scan - Diagram';

type Status = { kind: 'idle' | 'loading' | 'ready' } | { kind: 'error'; message: string };

export default function App() {
  const url = useMemo(() => readUrl(), []);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [data, setData] = useState<GraphData | null>(null);
  const [opt, setOpt] = useState<Options>({
    view: url.view, severity: 'all', leaves: {}, showBrs: false, showRuntime: false, listView: url.list
  });
  const [sel, setSel] = useState<Selection>(null);
  const [cmd, setCmd] = useState<ZoomCommand>({ type: 'fit', n: 0 });
  const lastFocus = useRef<HTMLElement | SVGElement | null>(null);

  useEffect(() => { setTitle(TITLE); }, []);

  useEffect(() => {
    if (!isSysId(url.requestId)) return;
    const ctrl = new AbortController();
    setStatus({ kind: 'loading' });
    fetchGraph(url.requestId, isSysId(url.runId) ? url.runId : null, ctrl.signal)
      .then(d => { setData(d); setStatus({ kind: 'ready' }); })
      .catch(e => { if (!ctrl.signal.aborted) setStatus({ kind: 'error', message: e && e.message ? e.message : 'Failed to load the graph.' }); });
    return () => ctrl.abort();
  }, [url]);

  const change = useCallback((patch: Partial<Options>) => {
    setOpt(prev => {
      const next = { ...prev, ...patch };
      if (patch.view !== undefined || patch.listView !== undefined) {
        writeUrl({ ...url, view: next.view, list: next.listView }, TITLE);
      }
      return next;
    });
  }, [url]);

  const open = useCallback((s: Selection) => {
    const active = document.activeElement as HTMLElement | null;
    if (active && !(active.closest && active.closest('.dg-panel'))) lastFocus.current = active;
    setSel(s);
  }, []);
  const close = useCallback(() => {
    setSel(null);
    const el = lastFocus.current;
    if (el && document.contains(el) && typeof (el as HTMLElement).focus === 'function') (el as HTMLElement).focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && sel) { e.preventDefault(); close(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sel, close]);

  const ix = useMemo(() => (data ? indexGraph(data) : null), [data]);
  const types = useMemo(() => (data ? typesPresent(data) : []), [data]);
  const vgraph = useMemo(() => (data ? buildGraph(data, opt) : null),
    [data, opt.view, opt.severity, opt.leaves]);
  const layout = useMemo(() => (vgraph ? computeLayout(vgraph, opt.showRuntime) : null), [vgraph, opt.showRuntime]);
  const visible = useMemo(() => {
    const hot = new Set([...(data?.hot_nodes || []), ...(data?.hot_path || [])]);
    return (n: GNode) => opt.leaves[n.kind] !== false && (opt.view !== 'hot' || hot.has(n.id));
  }, [data, opt.view, opt.leaves]);

  const live = status.kind === 'loading' ? 'Loading graph\u2026' : status.kind === 'error' ? `Error: ${status.message}`
    : status.kind === 'ready' && data ? `Graph loaded: ${data.nodes.length} nodes, ${data.edges.length} jumps.` : '';

  let body: React.ReactNode;
  if (!isSysId(url.requestId)) {
    body = <EmptyState title="No request selected" text="Open this diagram from a Code Graph Health Scan request, or add ?sysparm_request=<request sys_id> to the URL." />;
  } else if (status.kind === 'loading' || status.kind === 'idle') {
    body = <div className="dg-center"><Loader label="Loading graph" size="lg" /></div>;
  } else if (status.kind === 'error') {
    body = <div className="dg-pad"><Alert status="critical" header="Could not load the graph" content={status.message} /></div>;
  } else if (data && ix && layout) {
    const capped = data.capped || {};
    const noRun = !data.run;
    body = (
      <>
        <Header data={data} />
        {capped.nodes || capped.edges || capped.findings ? (
          <div className="dg-pad"><Alert status="warning" header="Large graph"
            content={`Showing first 200 nodes${capped.edges ? ', 400 jumps' : ''}${capped.findings ? ', 200 findings' : ''}. Open the report for the full picture.`} /></div>
        ) : null}
        {noRun || !data.nodes.length ? (
          <EmptyState title={noRun ? 'No analysis run yet' : 'Empty graph'}
            text={noRun ? 'Start an analysis on the request to build its code graph.' : 'This run produced no nodes to display.'} />
        ) : (
          <>
            <Toolbar opt={opt} onChange={change} types={types} onZoom={type => setCmd(c => ({ type, n: c.n + 1 }))} />
            <div className={'dg-main' + (sel ? ' dg-main--panel' : '')}>
              {opt.listView ? (
                <ListView data={data} ix={ix} visible={visible} onOpen={open} />
              ) : layout.nodes.length ? (
                <Canvas layout={layout} command={cmd} selectedId={sel ? sel.id : null} showRuntime={opt.showRuntime}
                  showBrs={opt.showBrs} hotView={opt.view === 'hot'} onOpen={open} />
              ) : (
                <EmptyState title="Nothing to show" text={opt.view === 'hot' ? 'No hot path was recorded for this run.' : 'All nodes are hidden by the current filters.'} />
              )}
              {sel ? <DetailPanel sel={sel} ix={ix} onSelect={open} onClose={close} /> : null}
            </div>
          </>
        )}
      </>
    );
  }

  return (
    <main className="dg-app">
      <div className="dg-sr-only" aria-live="polite" role="status">{live}</div>
      {body}
    </main>
  );
}
