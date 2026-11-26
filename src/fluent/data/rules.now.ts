import '@servicenow/sdk/global'
import { Record } from '@servicenow/sdk/core'

// Rule catalogue 1.0 - local performance rules evaluated per analysed slice by CGHPEngine

export const rulePerfQueryInLoop = Record({
    $id: Now.ID['rule_perf_query_in_loop'],
    table: 'x_snc_code_graph_h_rule',
    data: {
        rule_id: 'PERF-QUERY-IN-LOOP',
        name: 'Query inside a loop',
        description: 'A GlideRecord query() or get() runs inside a loop body (for / while / do / forEach).',
        category: 'local',
        default_severity: 'high',
        improvement_template:
            'Collect the keys inside the loop and run a single query with an IN condition (or a GlideAggregate) outside the loop.',
        active: true,
        catalogue_version: '1.0',
    },
})

export const rulePerfDmlInLoop = Record({
    $id: Now.ID['rule_perf_dml_in_loop'],
    table: 'x_snc_code_graph_h_rule',
    data: {
        rule_id: 'PERF-DML-IN-LOOP',
        name: 'Insert / update / delete inside a loop',
        description:
            'A record is written inside a loop body while Business Rules are not suppressed; every iteration runs the Business Rules of the target table.',
        category: 'local',
        default_severity: 'high',
        improvement_template:
            'Use a set-based operation (updateMultiple / deleteMultiple) or move the write out of the loop. If the triggered Business Rules are not needed, consider setWorkflow(false) deliberately.',
        active: true,
        catalogue_version: '1.0',
    },
})

export const rulePerfRowCount = Record({
    $id: Now.ID['rule_perf_rowcount'],
    table: 'x_snc_code_graph_h_rule',
    data: {
        rule_id: 'PERF-ROWCOUNT',
        name: 'getRowCount() used for counting',
        description: 'getRowCount() fetches all matching rows only to count them.',
        category: 'local',
        default_severity: 'medium',
        improvement_template: 'Use GlideAggregate with addAggregate(\'COUNT\') instead of getRowCount().',
        active: true,
        catalogue_version: '1.0',
    },
})

export const rulePerfUnbounded = Record({
    $id: Now.ID['rule_perf_unbounded'],
    table: 'x_snc_code_graph_h_rule',
    data: {
        rule_id: 'PERF-UNBOUNDED',
        name: 'Unbounded query',
        description: 'A GlideRecord query() runs without any filter (addQuery / addEncodedQuery / get) and without setLimit().',
        category: 'local',
        default_severity: 'medium',
        improvement_template: 'Add a filter (addQuery / addEncodedQuery) and/or setLimit() so the query does not read the whole table.',
        active: true,
        catalogue_version: '1.0',
    },
})

export const rulePerfLogHotpath = Record({
    $id: Now.ID['rule_perf_log_hotpath'],
    table: 'x_snc_code_graph_h_rule',
    data: {
        rule_id: 'PERF-LOG-HOTPATH',
        name: 'Logging inside a loop',
        description: 'gs.log / info / print / debug / warn / error runs inside a loop body.',
        category: 'local',
        default_severity: 'low',
        improvement_template: 'Log a single summary after the loop or guard the statement with a debug property.',
        active: true,
        catalogue_version: '1.0',
    },
})

export const rulePerfGetXmlWait = Record({
    $id: Now.ID['rule_perf_getxmlwait'],
    table: 'x_snc_code_graph_h_rule',
    data: {
        rule_id: 'PERF-GETXMLWAIT',
        name: 'Synchronous GlideAjax (getXMLWait)',
        description: 'GlideAjax.getXMLWait() blocks the browser until the server answers.',
        category: 'local',
        default_severity: 'high',
        improvement_template: 'Use the asynchronous getXMLAnswer() / getXML() with a callback.',
        active: true,
        catalogue_version: '1.0',
    },
})

// Runtime rule (R9) - raised by CGHPLogCorrelator, not by the static engine
export const rulePerfRuntimeOnly = Record({
    $id: Now.ID['rule_perf_runtime_only'],
    table: 'x_snc_code_graph_h_rule',
    data: {
        rule_id: 'PERF-RUNTIME-ONLY',
        name: 'Slow at runtime without a static finding',
        description:
            'Log correlation found an analysed artefact that is slow at runtime (Slow Scripts average of 1000 ms or more in the log window) while no static rule raised a finding on it.',
        category: 'runtime',
        default_severity: 'medium',
        improvement_template: 'Check data volume, missing indexes or the Business Rules it triggers.',
        active: true,
        catalogue_version: '1.0',
    },
})
