import React from 'react';
import { Button } from '@servicenow/react-components/Button';
import { GNode, GraphData, Selection } from '../types';
import { GraphIndex } from '../model/indexer';
import { kindLabel, SEV_SHORT, userMark, userMarkText } from '../model/constants';
import { text } from '../../utils/fields';
import { ArtefactTypeKey, typeForArtefact, typeForTable, typeInfo } from '../model/artefactTypes';
import { TypeChip } from './TypeChip';

interface Props {
  data: GraphData;
  ix: GraphIndex;
  visible: (n: GNode) => boolean;
  onOpen: (s: Selection) => void;
}

function NodeItem({ n, ix, onOpen }: { n: GNode; ix: GraphIndex; onOpen: Props['onOpen'] }) {
  const outs = ix.outEdges.get(n.id) || [];
  const trigs = ix.nodeTriggers.get(n.id) || [];
  const finds = ix.nodeFindings.get(n.id) || [];
  const sev = n.worst_severity ? ` \u00B7 ${SEV_SHORT[n.worst_severity]}` : '';
  const lt = !n.artefact_id ? typeInfo(typeForTable(n.artefact_table)) : null;
  const typeTxt = lt ? ` [${lt.label}]` : '';
  return (
    <li>
      <Button variant="tertiary" size="sm" label={`${kindLabel(n.kind)}: ${n.label}${typeTxt}${n.entry ? ' (entry)' : ''}${n.user_added ? ' (added by user)' : ''}${sev}`}
        onClicked={() => onOpen({ type: 'node', id: n.id })} />
      {outs.length || trigs.length || finds.length ? (
        <ul className="dg-list__sub">
          {outs.map(e => (
            <li key={e.id}>
              <Button variant="tertiary" size="sm"
                label={`Jump #${e.seq} ${e.kind} \u2192 ${(e.to && ix.nodes.get(e.to)?.label) || text(e.to)}${userMark(e) ? ' (' + userMarkText(userMark(e)) + ')' : ''}`}
                onClicked={() => onOpen({ type: 'edge', id: e.id })} />
            </li>
          ))}
          {trigs.map(t => (
            <li key={t.id}>
              <Button variant="tertiary" size="sm" label={`Trigger point: ${t.operation} ${t.table}${t.in_loop ? ' (in loop)' : ''}`}
                onClicked={() => onOpen({ type: 'trigger', id: t.id })} />
            </li>
          ))}
          {finds.map(f => (
            <li key={f.id} className="dg-list__finding">{`Finding ${SEV_SHORT[f.severity] || text(f.severity)}: ${text(f.rule_name)}${f.line ? ' (line ' + f.line + ')' : ''}`}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function ListView({ data, ix, visible, onOpen }: Props) {
  const groups: { id: string; name: string; type: ArtefactTypeKey | null; nodes: GNode[] }[] = data.artefacts.map(a => ({
    id: a.id, name: a.name, type: typeForArtefact(a), nodes: (ix.artefactNodes.get(a.id) || []).filter(visible)
  }));
  const loose = data.nodes.filter(n => !n.artefact_id && visible(n));
  if (loose.length) groups.push({ id: '_other', name: 'Outside analysed artefacts', type: null, nodes: loose });
  return (
    <section className="dg-list" aria-label="Graph as list">
      <ul className="dg-list__root">
        {groups.filter(g => g.nodes.length).map(g => (
          <li key={g.id}>
            <h3 className="dg-h3 dg-type">
              <TypeChip type={g.type} />
              <span>{`${typeInfo(g.type) ? '[' + typeInfo(g.type)!.label + '] ' : ''}${g.name} (${g.nodes.length})`}</span>
            </h3>
            <ul className="dg-list__nodes">
              {g.nodes.map(n => <NodeItem key={n.id} n={n} ix={ix} onOpen={onOpen} />)}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
