import React, { useState } from 'react';
import { Tabs } from '@servicenow/react-components/Tabs';
import { Select } from '@servicenow/react-components/Select';
import { Checkbox } from '@servicenow/react-components/Checkbox';
import { Toggle } from '@servicenow/react-components/Toggle';
import { Button } from '@servicenow/react-components/Button';
import { Options, SeverityFilter, ViewMode } from '../types';
import { LEAF_KINDS } from '../model/constants';
import { ArtefactType } from '../model/artefactTypes';
import { TypeTag } from './TypeChip';

interface Props {
  opt: Options;
  onChange: (patch: Partial<Options>) => void;
  onZoom: (type: 'in' | 'out' | 'fit') => void;
  /** Artefact types present in the graph (legend). */
  types?: ArtefactType[];
}

const VIEWS = [
  { id: 'full', label: 'Full' },
  { id: 'hot', label: 'Hot path' },
  { id: 'artefacts', label: 'Artefacts only' }
];
const SEVERITIES = [
  { id: 'all', label: 'All severities' },
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium and above' },
  { id: 'low', label: 'Low and above' }
];

/** Reads the value from a ServiceNow component event (payload.value per docs). */
export function eventValue(e: any): any {
  const d = e && e.detail;
  if (!d) return undefined;
  return d.payload && d.payload.value !== undefined ? d.payload.value : d.value;
}

export function Toolbar({ opt, onChange, onZoom, types = [] }: Props) {
  const [legend, setLegend] = useState(true);
  return (
    <section className="dg-toolbar" aria-label="Diagram controls">
      <div className="dg-toolbar__row">
        <Tabs items={VIEWS} selectedItem={opt.view} size="sm" configAria={{ tablist: { 'aria-label': 'Diagram view' } }}
          onSelectedItemSet={e => onChange({ view: eventValue(e) as ViewMode })} />
        <div className="dg-toolbar__sev">
          <Select label="Severity" size="sm" items={SEVERITIES} selectedItem={opt.severity} manageSelectedItem
            fieldLayout={{ layout: 'horizontal', columns: ['auto', '1fr'] }}
            onSelectedItemSet={e => onChange({ severity: eventValue(e) as SeverityFilter })} />
        </div>
        <div className="dg-toolbar__zoom" role="group" aria-label="Zoom">
          <Button label="Zoom in" size="sm" variant="secondary" onClicked={() => onZoom('in')} />
          <Button label="Zoom out" size="sm" variant="secondary" onClicked={() => onZoom('out')} />
          <Button label="Fit" size="sm" variant="secondary" onClicked={() => onZoom('fit')} />
        </div>
      </div>
      <div className="dg-toolbar__row">
        <fieldset className="dg-fieldset">
          <legend className="dg-legend">Show leaves</legend>
          {LEAF_KINDS.map(k => (
            <Checkbox key={k.id} label={k.label} size="sm" checked={opt.leaves[k.id] !== false} manageChecked
              onCheckedSet={e => onChange({ leaves: { ...opt.leaves, [k.id]: !!eventValue(e) } })} />
          ))}
        </fieldset>
        <Toggle label="Triggered Business Rules" size="sm" checked={opt.showBrs} manageChecked
          onCheckedSet={e => onChange({ showBrs: !!eventValue(e) })} />
        <Toggle label="Runtime badges" size="sm" checked={opt.showRuntime} manageChecked
          onCheckedSet={e => onChange({ showRuntime: !!eventValue(e) })} />
        <Toggle label="List view" size="sm" checked={opt.listView} manageChecked
          onCheckedSet={e => onChange({ listView: !!eventValue(e) })} />
        {types.length ? (
          <Toggle label="Type legend" size="sm" checked={legend} manageChecked
            onCheckedSet={e => setLegend(!!eventValue(e))} />
        ) : null}
      </div>
      {types.length && legend ? (
        <div className="dg-toolbar__row dg-typelegend">
          <span className="dg-typelegend__title" id="dg-typelegend-title">Artefact types</span>
          <ul className="dg-typelegend__list" aria-labelledby="dg-typelegend-title">
            {types.map(t => <li key={t.key}><TypeTag type={t.key} /></li>)}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
