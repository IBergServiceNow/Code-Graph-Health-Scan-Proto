export type Severity = 'high' | 'medium' | 'low' | 'info';

export interface Runtime {
  status?: string;
  avg_ms?: number | null;
  hit_count?: number | null;
  error_count?: number | null;
}

export interface GNode {
  id: string;
  node_sys_id: string | null;
  artefact_id: string | null;
  kind: string;
  node_type: string;
  label: string;
  artefact_name?: string;
  /** Artefact table of the node (also set for leaves such as boundary nodes). */
  artefact_table?: string;
  field_name?: string;
  line_start?: number | null;
  line_end?: number | null;
  depth: number | null;
  entry: boolean;
  worst_severity: Severity | null;
  findings_count: number;
  runtime: Runtime | null;
  /** True when an incoming jump was added or asserted by the user (R6). */
  user_added?: boolean;
}

export interface GEdge {
  id: string;
  from: string | null;
  to: string | null;
  kind: string;
  seq: number;
  line?: number | null;
  link_type?: string;
  reachability?: string;
  status?: string;
  decision?: string;
  code?: string;
}

export interface TriggerBr {
  name: string;
  when: string;
  order: number | string;
  likelihood: string;
  business_rule_sys_id?: string;
}

export interface GTrigger {
  id: string;
  node_id: string | null;
  line?: number | null;
  operation: string;
  table: string;
  in_loop: boolean;
  suppressed: boolean;
  sync_br_count: number;
  async_br_count: number;
  hidden_note?: string;
  brs: TriggerBr[];
  more_brs?: number;
  runtime: Runtime | null;
}

export interface GFinding {
  id: string;
  node_id: string | null;
  trigger_id: string | null;
  rule_id?: string;
  rule_name: string;
  severity: Severity;
  line?: number | null;
  problem?: string;
  impact?: string;
  improvement?: string;
  runtime_status?: string | null;
  code?: string;
  ignored?: boolean;
}

export interface GArtefact {
  id: string;
  name: string;
  table?: string;
  type?: string;
  type_label?: string;
  scope_name?: string;
  in_scope?: boolean;
}

export interface GraphData {
  request: {
    sys_id: string; number: string; short_description?: string; application?: string;
    artefact_type?: string; artefact_name?: string; analysis_status?: string; mode?: string;
  };
  run: {
    sys_id: string; run_number?: string | number; status?: string; truncated_reason?: string;
  } | null;
  report: { sys_id: string; version: number | string; link: string } | null;
  stats: {
    artefacts: number; functions: number; jumps: number; trigger_points: number;
    triggered_brs?: number; confirmed: number;
    findings: { high: number; medium: number; low: number; info: number };
  };
  artefacts: GArtefact[];
  nodes: GNode[];
  edges: GEdge[];
  triggers: GTrigger[];
  findings: GFinding[];
  hot_path: string[];
  hot_nodes: string[];
  capped?: { nodes?: boolean; edges?: boolean; findings?: boolean; paths?: boolean };
  source?: 'run' | 'report_snapshot';
}

export type ViewMode = 'full' | 'hot' | 'artefacts';
export type SeverityFilter = 'all' | 'high' | 'medium' | 'low';
export type Selection = { type: 'node' | 'edge' | 'trigger'; id: string } | null;

export interface Options {
  view: ViewMode;
  severity: SeverityFilter;
  leaves: Record<string, boolean>;
  showBrs: boolean;
  showRuntime: boolean;
  listView: boolean;
}
