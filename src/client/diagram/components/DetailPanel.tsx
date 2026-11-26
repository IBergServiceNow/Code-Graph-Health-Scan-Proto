import React, { useEffect, useRef } from 'react';
import { ButtonIconic } from '@servicenow/react-components/ButtonIconic';
import { Button } from '@servicenow/react-components/Button';
import { GEdge, GTrigger, Selection } from '../types';
import { GraphIndex } from '../model/indexer';
import { brCount, kindLabel, runtimeText, userMark, userMarkText } from '../model/constants';
import { Code, Facts, FindingList } from './Findings';
import { text } from '../../utils/fields';
import { ArtefactTypeKey, typeForArtefact, typeForNode } from '../model/artefactTypes';
import { TypeTag } from './TypeChip';

interface Props {
  sel: Exclude<Selection, null>;
  ix: GraphIndex;
  onSelect: (s: Selection) => void;
  onClose: () => void;
}

function TypeLine({ type }: { type: ArtefactTypeKey | null }) {
  if (!type) return null;
  return <p className="dg-typeline"><span className="dg-typeline__k">Type:</span> <TypeTag type={type} /></p>;
}

function nodeName(ix: GraphIndex, id: string | null) {
  const n = id ? ix.nodes.get(id) : undefined;
  return n ? n.label : text(id);
}

function JumpList({ title, edges, ix, dir, onSelect }: { title: string; edges: GEdge[]; ix: GraphIndex; dir: 'in' | 'out'; onSelect: Props['onSelect'] }) {
  return (
    <section className="dg-section">
      <h3 className="dg-h3">{`${title} (${edges.length})`}</h3>
      {edges.length ? (
        <ul className="dg-plain">
          {edges.map(e => (
            <li key={e.id}>
              <Button variant="tertiary" size="sm" label={`#${e.seq} ${e.kind} ${dir === 'out' ? '\u2192' : '\u2190'} ${nodeName(ix, dir === 'out' ? e.to : e.from)}${userMark(e) ? ' (' + userMarkText(userMark(e)).toLowerCase() + ')' : ''}`}
                onClicked={() => onSelect({ type: 'edge', id: e.id })} />
            </li>
          ))}
        </ul>
      ) : <p className="dg-muted">None</p>}
    </section>
  );
}

function NodeBody({ id, ix, onSelect }: { id: string; ix: GraphIndex; onSelect: Props['onSelect'] }) {
  if (id.indexOf('A:') === 0) {
    const a = ix.artefacts.get(id.slice(2));
    const members = ix.artefactNodes.get(id.slice(2)) || [];
    return (
      <>
        <h2 className="dg-h2">{text(a ? a.name : id)}</h2>
        <TypeLine type={typeForArtefact(a) || 'other'} />
        <Facts rows={[['Scope', a && a.scope_name], ['In scope', a && a.in_scope], ['Functions', members.length]]} />
        <ul className="dg-plain">
          {members.map(m => (
            <li key={m.id}><Button variant="tertiary" size="sm" label={m.label} onClicked={() => onSelect({ type: 'node', id: m.id })} /></li>
          ))}
        </ul>
      </>
    );
  }
  const n = ix.nodes.get(id);
  if (!n) return <p>Node not found.</p>;
  const rt = n.runtime;
  const lines = n.line_start != null ? `${n.line_start}${n.line_end != null && n.line_end !== n.line_start ? '\u2013' + n.line_end : ''}` : '';
  const trigs = ix.nodeTriggers.get(id) || [];
  const marks = (ix.inEdges.get(id) || []).map(userMark);
  const nodeMark = marks.indexOf('asserted') >= 0 ? 'asserted' : marks.indexOf('added') >= 0 || n.user_added ? 'added' : '';
  return (
    <>
      <h2 className="dg-h2">{text(n.label)}</h2>
      {nodeMark ? <p className="dg-note">{userMarkText(nodeMark)}</p> : null}
      <TypeLine type={typeForNode(n, ix.artefacts)} />
      <Facts rows={[['Artefact', n.artefact_name], ['Lines', lines], ['Kind', kindLabel(n.kind)], ['Node type', n.node_type], ['Depth', n.depth], ['Entry', !!n.entry]]} />
      <section className="dg-section">
        <h3 className="dg-h3">Findings</h3>
        <FindingList findings={ix.nodeFindings.get(id) || []} />
      </section>
      {rt ? (
        <section className="dg-section">
          <h3 className="dg-h3">Runtime</h3>
          <Facts rows={[['Status', rt.status], ['Average', rt.avg_ms != null ? `${Math.round(rt.avg_ms)} ms` : ''], ['Runs', rt.hit_count], ['Errors', rt.error_count]]} />
        </section>
      ) : null}
      {trigs.length ? (
        <section className="dg-section">
          <h3 className="dg-h3">{`Trigger points (${trigs.length})`}</h3>
          <ul className="dg-plain">
            {trigs.map(t => (
              <li key={t.id}><Button variant="tertiary" size="sm" label={`${t.operation} ${t.table}${t.line ? ' (line ' + t.line + ')' : ''}`} onClicked={() => onSelect({ type: 'trigger', id: t.id })} /></li>
            ))}
          </ul>
        </section>
      ) : null}
      <JumpList title="Jumps in" edges={ix.inEdges.get(id) || []} ix={ix} dir="in" onSelect={onSelect} />
      <JumpList title="Jumps out" edges={ix.outEdges.get(id) || []} ix={ix} dir="out" onSelect={onSelect} />
    </>
  );
}

function EdgeBody({ e, ix, onSelect }: { e: GEdge; ix: GraphIndex; onSelect: Props['onSelect'] }) {
  return (
    <>
      <h2 className="dg-h2">{`Jump #${e.seq} ${e.kind}`}</h2>
      {userMark(e) ? <p className="dg-note">{userMarkText(userMark(e))}</p> : null}
      <p>
        <Button variant="tertiary" size="sm" label={`From: ${nodeName(ix, e.from)}`} onClicked={() => e.from && onSelect({ type: 'node', id: e.from })} />
        <Button variant="tertiary" size="sm" label={`To: ${nodeName(ix, e.to)}`} onClicked={() => e.to && onSelect({ type: 'node', id: e.to })} />
      </p>
      <Facts rows={[['Sequence', e.seq], ['Kind', e.kind], ['Link type', e.link_type], ['Reachability', e.reachability], ['Status', e.status], ['Decision', e.decision], ['Line', e.line]]} />
      <Code code={e.code} />
    </>
  );
}

function TriggerBody({ t, ix, onSelect }: { t: GTrigger; ix: GraphIndex; onSelect: Props['onSelect'] }) {
  return (
    <>
      <h2 className="dg-h2">{`Trigger point: ${t.operation} ${t.table}`}</h2>
      {t.node_id ? <Button variant="tertiary" size="sm" label={`In: ${nodeName(ix, t.node_id)}`} onClicked={() => onSelect({ type: 'node', id: t.node_id as string })} /> : null}
      <Facts rows={[['Operation', t.operation], ['Table', t.table], ['Line', t.line], ['In loop', !!t.in_loop], ['Suppressed', !!t.suppressed],
        ['Sync BRs', t.sync_br_count], ['Async BRs', t.async_br_count], ['Runtime', runtimeText(t.runtime)]]} />
      {t.hidden_note ? <p className="dg-note">{text(t.hidden_note)}</p> : null}
      <section className="dg-section">
        <h3 className="dg-h3">{`Triggered Business Rules (${brCount(t)})`}</h3>
        {t.brs.length ? (
          <table className="dg-table">
            <caption className="dg-muted">Not analysed: business rule code is listed, not followed.</caption>
            <thead><tr><th scope="col">When</th><th scope="col">Order</th><th scope="col">Name</th><th scope="col">Will / may run</th></tr></thead>
            <tbody>
              {t.brs.map((b, i) => (
                <tr key={i}><td>{text(b.when)}</td><td>{text(b.order)}</td><td>{text(b.name)}</td><td>{text(b.likelihood)}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <p className="dg-muted">No business rules listed (not analysed).</p>}
        {t.more_brs ? <p className="dg-muted">{`+${t.more_brs} more not shown`}</p> : null}
      </section>
      <section className="dg-section">
        <h3 className="dg-h3">Findings</h3>
        <FindingList findings={ix.triggerFindings.get(t.id) || []} />
      </section>
    </>
  );
}

export function DetailPanel({ sel, ix, onSelect, onClose }: Props) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (ref.current) ref.current.focus(); }, [sel.type, sel.id]);
  let body: React.ReactNode = <p>Item not found.</p>;
  if (sel.type === 'node') body = <NodeBody id={sel.id} ix={ix} onSelect={onSelect} />;
  else if (sel.type === 'edge') { const e = ix.edges.get(sel.id); if (e) body = <EdgeBody e={e} ix={ix} onSelect={onSelect} />; }
  else { const t = ix.triggers.get(sel.id); if (t) body = <TriggerBody t={t} ix={ix} onSelect={onSelect} />; }
  return (
    <aside className="dg-panel" aria-label="Details" tabIndex={-1} ref={ref}>
      <div className="dg-panel__close">
        <ButtonIconic icon="close-outline" variant="tertiary" bare tooltipContent="Close details"
          configAria={{ 'aria-label': 'Close details' }} onClicked={onClose} />
      </div>
      <div className="dg-panel__body">{body}</div>
    </aside>
  );
}
