import '@servicenow/sdk/global'
import { Record, default_view } from '@servicenow/sdk/core'

// Related lists (end-of-form) on the default view. Implicit relationships via reference fields.

// ---- Analysis Request ----
const requestRelatedList = Record({
    $id: Now.ID['x_snc_code_graph_h_request_related_list'],
    table: 'sys_ui_related_list',
    data: {
        name: 'x_snc_code_graph_h_request',
        view: default_view,
        calculated_name: 'Analysis Request - Default view',
        sys_domain: 'global',
        sys_domain_path: '/',
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_request_entry_point_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: requestRelatedList, position: 0, related_list: 'x_snc_code_graph_h_entry_point.request' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_request_run_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: requestRelatedList, position: 1, related_list: 'x_snc_code_graph_h_run.request' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_request_interaction_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: requestRelatedList, position: 2, related_list: 'x_snc_code_graph_h_interaction.request' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_request_follow_up_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: requestRelatedList, position: 3, related_list: 'x_snc_code_graph_h_request.follow_up_of' },
})

// ---- Analysis Run ----
const runRelatedList = Record({
    $id: Now.ID['x_snc_code_graph_h_run_related_list'],
    table: 'sys_ui_related_list',
    data: {
        name: 'x_snc_code_graph_h_run',
        view: default_view,
        calculated_name: 'Analysis Run - Default view',
        sys_domain: 'global',
        sys_domain_path: '/',
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_run_node_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: runRelatedList, position: 0, related_list: 'x_snc_code_graph_h_node.run' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_run_jump_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: runRelatedList, position: 1, related_list: 'x_snc_code_graph_h_jump.run' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_run_trigger_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: runRelatedList, position: 2, related_list: 'x_snc_code_graph_h_trigger.run' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_run_finding_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: runRelatedList, position: 3, related_list: 'x_snc_code_graph_h_finding.run' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_run_evidence_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: runRelatedList, position: 4, related_list: 'x_snc_code_graph_h_evidence.run' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_run_report_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: runRelatedList, position: 5, related_list: 'x_snc_code_graph_h_report.run' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_run_interaction_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: runRelatedList, position: 6, related_list: 'x_snc_code_graph_h_interaction.run' },
})

// ---- Trigger Point ----
const triggerRelatedList = Record({
    $id: Now.ID['x_snc_code_graph_h_trigger_related_list'],
    table: 'sys_ui_related_list',
    data: {
        name: 'x_snc_code_graph_h_trigger',
        view: default_view,
        calculated_name: 'Trigger Point - Default view',
        sys_domain: 'global',
        sys_domain_path: '/',
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_trigger_trig_br_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: triggerRelatedList, position: 0, related_list: 'x_snc_code_graph_h_trig_br.trigger_point' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_trigger_finding_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: triggerRelatedList, position: 1, related_list: 'x_snc_code_graph_h_finding.trigger_point' },
})

// ---- Graph Node ----
const nodeRelatedList = Record({
    $id: Now.ID['x_snc_code_graph_h_node_related_list'],
    table: 'sys_ui_related_list',
    data: {
        name: 'x_snc_code_graph_h_node',
        view: default_view,
        calculated_name: 'Graph Node - Default view',
        sys_domain: 'global',
        sys_domain_path: '/',
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_node_finding_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: nodeRelatedList, position: 0, related_list: 'x_snc_code_graph_h_finding.node' },
})
Record({
    $id: Now.ID['x_snc_code_graph_h_node_trigger_entry'],
    table: 'sys_ui_related_list_entry',
    data: { list_id: nodeRelatedList, position: 1, related_list: 'x_snc_code_graph_h_trigger.node' },
})
