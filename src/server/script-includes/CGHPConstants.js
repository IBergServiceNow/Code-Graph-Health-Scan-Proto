var CGHPConstants = Class.create();
CGHPConstants.prototype = {
    initialize: function () {},
    type: 'CGHPConstants',
};

/** O18: app table names (short key -> full table name). */
CGHPConstants.TABLES = {
    request: 'x_snc_code_graph_h_request',
    entry_point: 'x_snc_code_graph_h_entry_point',
    interaction: 'x_snc_code_graph_h_interaction',
    run: 'x_snc_code_graph_h_run',
    node: 'x_snc_code_graph_h_node',
    jump: 'x_snc_code_graph_h_jump',
    trigger: 'x_snc_code_graph_h_trigger',
    trig_br: 'x_snc_code_graph_h_trig_br',
    finding: 'x_snc_code_graph_h_finding',
    evidence: 'x_snc_code_graph_h_evidence',
    rule: 'x_snc_code_graph_h_rule',
    app_team: 'x_snc_code_graph_h_app_team',
    decision: 'x_snc_code_graph_h_decision',
    report: 'x_snc_code_graph_h_report',
};

/** O18: artefact_type -> artefact table (CGHPRulebook.ARTEFACT_TABLES points here). */
CGHPConstants.ARTEFACT_TABLES = {
    business_rule: 'sys_script',
    script_include: 'sys_script_include',
    ui_action: 'sys_ui_action',
    script_action: 'sysevent_script_action',
    scheduled_job: 'sysauto_script',
    client_script: 'sys_script_client',
};

/** O18: artefact types offered by the agent tool layer (scheduled_job intentionally excluded). */
CGHPConstants.SUPPORTED_AGENT_TYPES = ['business_rule', 'script_include', 'ui_action', 'script_action', 'client_script'];
