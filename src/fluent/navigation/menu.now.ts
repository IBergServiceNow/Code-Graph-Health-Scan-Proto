import '@servicenow/sdk/global'
import { ApplicationMenu, Record } from '@servicenow/sdk/core'
import { viewerRole } from '../security/roles.now'

export const codeGraphMenu = ApplicationMenu({
    $id: Now.ID['x_snc_code_graph_h_app_menu'],
    title: 'Code Graph Health Scan Proto 1',
    hint: 'Guided, reachability-bounded performance analysis of scripted artefacts',
    description: 'Prototype (iteration 1) of Code Graph Health Scan',
    roles: [viewerRole],
    active: true,
    category: '',
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_requests'],
    table: 'sys_app_module',
    data: {
        title: 'Analysis Requests',
        application: codeGraphMenu,
        link_type: 'LIST',
        name: 'x_snc_code_graph_h_request',
        roles: ['x_snc_code_graph_h.viewer'],
        active: true,
        order: 100,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_new_request'],
    table: 'sys_app_module',
    data: {
        title: 'Create New Request',
        application: codeGraphMenu,
        link_type: 'NEW',
        name: 'x_snc_code_graph_h_request',
        roles: ['x_snc_code_graph_h.analyst'],
        active: true,
        order: 200,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_runs'],
    table: 'sys_app_module',
    data: {
        title: 'Analysis Runs',
        application: codeGraphMenu,
        link_type: 'LIST',
        name: 'x_snc_code_graph_h_run',
        roles: ['x_snc_code_graph_h.viewer'],
        active: true,
        order: 300,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_findings'],
    table: 'sys_app_module',
    data: {
        title: 'Findings',
        application: codeGraphMenu,
        link_type: 'LIST',
        name: 'x_snc_code_graph_h_finding',
        roles: ['x_snc_code_graph_h.viewer'],
        active: true,
        order: 400,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_reports'],
    table: 'sys_app_module',
    data: {
        title: 'Reports',
        application: codeGraphMenu,
        link_type: 'LIST',
        name: 'x_snc_code_graph_h_report',
        roles: ['x_snc_code_graph_h.viewer'],
        active: true,
        order: 500,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_diagrams'],
    table: 'sys_app_module',
    data: {
        title: 'Code Graph Diagrams',
        application: codeGraphMenu,
        link_type: 'LIST',
        name: 'x_snc_code_graph_h_request',
        filter: 'analysis_statusINcompleted,partial,truncated^latest_runISNOTEMPTY^ORDERBYDESCsys_updated_on',
        hint: 'Finished analyses: open one and use Open diagram',
        roles: ['x_snc_code_graph_h.viewer'],
        active: true,
        order: 550,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_admin_separator'],
    table: 'sys_app_module',
    data: {
        title: 'Administration',
        application: codeGraphMenu,
        link_type: 'SEPARATOR',
        roles: ['x_snc_code_graph_h.lead'],
        active: true,
        order: 600,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_decisions'],
    table: 'sys_app_module',
    data: {
        title: 'Finding Decisions',
        application: codeGraphMenu,
        link_type: 'LIST',
        name: 'x_snc_code_graph_h_decision',
        roles: ['x_snc_code_graph_h.lead'],
        active: true,
        order: 700,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_rules'],
    table: 'sys_app_module',
    data: {
        title: 'Performance Rules',
        application: codeGraphMenu,
        link_type: 'LIST',
        name: 'x_snc_code_graph_h_rule',
        roles: ['x_snc_code_graph_h.admin'],
        active: true,
        order: 800,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_app_teams'],
    table: 'sys_app_module',
    data: {
        title: 'Application Teams',
        application: codeGraphMenu,
        link_type: 'LIST',
        name: 'x_snc_code_graph_h_app_team',
        roles: ['x_snc_code_graph_h.admin'],
        active: true,
        order: 900,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_interactions'],
    table: 'sys_app_module',
    data: {
        title: 'Interactions',
        application: codeGraphMenu,
        link_type: 'LIST',
        name: 'x_snc_code_graph_h_interaction',
        roles: ['x_snc_code_graph_h.admin'],
        active: true,
        order: 1000,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_blocked_attempts'],
    table: 'sys_app_module',
    data: {
        title: 'Blocked Attempts',
        application: codeGraphMenu,
        link_type: 'LIST',
        name: 'x_snc_code_graph_h_interaction',
        filter: 'type=rule_violation_blocked^ORDERBYDESCsys_created_on',
        hint: 'Rulebook violations that were blocked and traced',
        roles: ['x_snc_code_graph_h.lead'],
        active: true,
        order: 750,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})

Record({
    $id: Now.ID['x_snc_code_graph_h_module_properties'],
    table: 'sys_app_module',
    data: {
        title: 'Properties',
        application: codeGraphMenu,
        link_type: 'DIRECT',
        query: 'system_properties_ui.do?sysparm_category=Code%20Graph%20Health%20Scan%20Proto%201&sysparm_title=Code%20Graph%20Health%20Scan%20Proto%201%20Properties',
        hint: 'Rulebook settings: stops, limits, logs, security, reuse and retention',
        roles: ['x_snc_code_graph_h.admin'],
        active: true,
        order: 1100,
        mobile_view_name: 'Mobile',
        override_menu_roles: false,
        require_confirmation: true,
        sys_domain: 'global',
        sys_domain_path: '/',
        uncancelable: false,
    },
})
