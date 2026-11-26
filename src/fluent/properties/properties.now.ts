import '@servicenow/sdk/global'
import { Property, Record } from '@servicenow/sdk/core'
import { adminRole, analystRole } from '../security/roles.now'

/*
 * Code Graph Health Scan Proto 1 - system properties (rulebook settings).
 * Read access: analyst (admin/lead inherit). Write access: admin only.
 * All values are validated at runtime by CGHPSettings (invalid -> stricter safe default, out of range -> clamped).
 */

// ---------------------------------------------------------------- Stops
export const propStopsProfile = Property({
    $id: Now.ID['prop_stops_profile'],
    name: 'x_snc_code_graph_h.stops.profile',
    type: 'choicelist',
    choices: ['strict', 'balanced', 'light', 'custom'],
    value: 'balanced',
    description:
        'Stop profile for guided analysis. Allowed: strict | balanced | light | custom. strict = no narrated mode, pause on internal jumps, checkpoint every 5 jumps, pause on loop triggers and high findings. balanced = checkpoint every 10 jumps, pause on loop triggers. light = checkpoint every 20 jumps, no optional pauses. custom = use the individual stops.* properties. Invalid value falls back to strict. Default: balanced.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propStopsAllowedModes = Property({
    $id: Now.ID['prop_stops_allowed_modes'],
    name: 'x_snc_code_graph_h.stops.allowed_modes',
    type: 'string',
    value: 'narrated,step_through',
    description:
        'Comma-separated list of analysis modes users may choose. Allowed tokens: narrated, step_through. The strict profile always removes narrated. Invalid or empty value falls back to step_through. Default: narrated,step_through.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propStopsPauseOnInternalJump = Property({
    $id: Now.ID['prop_stops_pause_on_internal_jump'],
    name: 'x_snc_code_graph_h.stops.pause_on_internal_jump',
    type: 'boolean',
    value: false,
    description:
        'Not active in Proto 1. Custom profile only: pause before following a jump inside the same artefact. Allowed: true | false. Default: false.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propStopsCheckpointEveryNJumps = Property({
    $id: Now.ID['prop_stops_checkpoint_every_n_jumps'],
    name: 'x_snc_code_graph_h.stops.checkpoint_every_n_jumps',
    type: 'integer',
    value: 10,
    description:
        'Not active in Proto 1. Custom profile only: insert a checkpoint pause every N jumps (0 = no periodic checkpoint). Allowed range: 0-50 (clamped). Default: 10.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propStopsPauseOnLoopTrigger = Property({
    $id: Now.ID['prop_stops_pause_on_loop_trigger'],
    name: 'x_snc_code_graph_h.stops.pause_on_loop_trigger',
    type: 'boolean',
    value: true,
    description:
        'Not active in Proto 1. Custom profile only: pause when a database operation inside a loop triggers business rules. Allowed: true | false. Default: true.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propStopsPauseOnHighFinding = Property({
    $id: Now.ID['prop_stops_pause_on_high_finding'],
    name: 'x_snc_code_graph_h.stops.pause_on_high_finding',
    type: 'boolean',
    value: false,
    description:
        'Not active in Proto 1. Custom profile only: pause whenever a high severity finding is raised. Allowed: true | false. Default: false.',
    roles: { read: [analystRole], write: [adminRole] },
})

// ---------------------------------------------------------------- Limits
export const propLimitsMaxDepth = Property({
    $id: Now.ID['prop_limits_max_depth'],
    name: 'x_snc_code_graph_h.limits.max_depth',
    type: 'integer',
    value: 6,
    description:
        'Ceiling for reference depth followed from the entry points. Requests may only lower it (R7). Allowed range: 1-10 (clamped). Default: 6.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLimitsMaxNodes = Property({
    $id: Now.ID['prop_limits_max_nodes'],
    name: 'x_snc_code_graph_h.limits.max_nodes',
    type: 'integer',
    value: 50,
    description:
        'Ceiling for the number of graph nodes per run. Requests may only lower it (R7). Allowed range: 5-150 (clamped). Default: 50.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLimitsMaxFunctionsPerSi = Property({
    $id: Now.ID['prop_limits_max_functions_per_si'],
    name: 'x_snc_code_graph_h.limits.max_functions_per_si',
    type: 'integer',
    value: 3,
    description:
        'Maximum number of named Script Include functions selected as entry points (R2, "all functions" is never allowed). Allowed range: 1-5 (clamped). Default: 3.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLimitsMaxEntryPoints = Property({
    $id: Now.ID['prop_limits_max_entry_points'],
    name: 'x_snc_code_graph_h.limits.max_entry_points',
    type: 'integer',
    value: 3,
    description: 'Maximum number of explicit entry points per request (R3). Allowed range: 1-5 (clamped). Default: 3.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLimitsMaxBoundaryExtensions = Property({
    $id: Now.ID['prop_limits_max_boundary_extensions'],
    name: 'x_snc_code_graph_h.limits.max_boundary_extensions',
    type: 'integer',
    value: 3,
    description:
        'Maximum number of confirmed scope-boundary extensions per run (references are added one at a time, R6). Allowed range: 0-10 (clamped). Default: 3.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLimitsMaxRunsPerRequest = Property({
    $id: Now.ID['prop_limits_max_runs_per_request'],
    name: 'x_snc_code_graph_h.limits.max_runs_per_request',
    type: 'integer',
    value: 5,
    description: 'Maximum number of analysis runs per request. Allowed range: 1-10 (clamped). Default: 5.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLimitsMaxRunSeconds = Property({
    $id: Now.ID['prop_limits_max_run_seconds'],
    name: 'x_snc_code_graph_h.limits.max_run_seconds',
    type: 'integer',
    value: 300,
    description:
        'Maximum working time of a single run in seconds before it is truncated. Allowed range: 30-900 (clamped). Default: 300.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLimitsMaxRequestsPerUserAppDay = Property({
    $id: Now.ID['prop_limits_max_requests_per_user_app_day'],
    name: 'x_snc_code_graph_h.limits.max_requests_per_user_app_day',
    type: 'integer',
    value: 10,
    description:
        'Rate limit: maximum number of requests one user may open per application per day. Allowed range: 1-50 (clamped). Default: 10.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLimitsSuggestionListSize = Property({
    $id: Now.ID['prop_limits_suggestion_list_size'],
    name: 'x_snc_code_graph_h.limits.suggestion_list_size',
    type: 'integer',
    value: 5,
    description:
        'Number of suggestions shown per selection step (artefacts, fields, references). Allowed range: 1-10 (clamped). Default: 5.',
    roles: { read: [analystRole], write: [adminRole] },
})

// ---------------------------------------------------------------- Logs
export const propLogsEnabled = Property({
    $id: Now.ID['prop_logs_enabled'],
    name: 'x_snc_code_graph_h.logs.enabled',
    type: 'boolean',
    value: true,
    description: 'Enable runtime log evidence collection for findings. Allowed: true | false. Default: true.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLogsMaxWindowDays = Property({
    $id: Now.ID['prop_logs_max_window_days'],
    name: 'x_snc_code_graph_h.logs.max_window_days',
    type: 'integer',
    value: 30,
    description: 'Maximum log look-back window in days a request may use. Allowed range: 1-90 (clamped). Default: 30.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLogsSources = Property({
    $id: Now.ID['prop_logs_sources'],
    name: 'x_snc_code_graph_h.logs.sources',
    type: 'string',
    value: 'sys_script_pattern,sys_query_pattern,syslog_transaction,syslog_app_scope,sys_outbound_http_log,sysevent,syslog_cancellation',
    description:
        'Comma-separated list of log tables used as runtime evidence. Allowed tokens: sys_script_pattern, sys_query_pattern, syslog_transaction, syslog_app_scope, sys_outbound_http_log, sysevent, syslog_cancellation. Unknown tokens are ignored; empty falls back to the default list.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propLogsMaxSampleRows = Property({
    $id: Now.ID['prop_logs_max_sample_rows'],
    name: 'x_snc_code_graph_h.logs.max_sample_rows',
    type: 'integer',
    value: 3,
    description: 'Not active in Proto 1: log samples are never stored.',
    roles: { read: [analystRole], write: [adminRole] },
})

// ---------------------------------------------------------------- Security
export const propSecurityCrossTeamSummary = Property({
    $id: Now.ID['prop_security_cross_team_summary'],
    name: 'x_snc_code_graph_h.security.cross_team_summary',
    type: 'boolean',
    value: false,
    description:
        'Not active in Proto 1. Allow anonymised cross-team summary metrics to be shown to non-admins. Allowed: true | false. Default: false.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propSecurityElevatedLogMetrics = Property({
    $id: Now.ID['prop_security_elevated_log_metrics'],
    name: 'x_snc_code_graph_h.security.elevated_log_metrics',
    type: 'boolean',
    value: true,
    description:
        'Allow elevated (system context) reads of log metrics; every such read is traced as an elevated_log_read interaction. Allowed: true | false. Default: false.',
    roles: { read: [analystRole], write: [adminRole] },
})

// ---------------------------------------------------------------- Reuse
export const propReuseEnabled = Property({
    $id: Now.ID['prop_reuse_enabled'],
    name: 'x_snc_code_graph_h.reuse.enabled',
    type: 'boolean',
    value: true,
    description:
        'Offer reuse of unchanged nodes from a baseline run. Allowed: true | false. Default: true.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propReuseBaselineMaxAgeDays = Property({
    $id: Now.ID['prop_reuse_baseline_max_age_days'],
    name: 'x_snc_code_graph_h.reuse.baseline_max_age_days',
    type: 'integer',
    value: 90,
    description:
        'Maximum age in days of a run usable as baseline. Allowed range: 1-365 (clamped). Default: 90.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propReuseSuggestPriorAssertions = Property({
    $id: Now.ID['prop_reuse_suggest_prior_assertions'],
    name: 'x_snc_code_graph_h.reuse.suggest_prior_assertions',
    type: 'boolean',
    value: true,
    description:
        'Not active in Proto 1. Suggest assertions given in prior runs for unresolved references (user still confirms). Allowed: true | false. Default: true.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propReuseSuggestPriorExtensions = Property({
    $id: Now.ID['prop_reuse_suggest_prior_extensions'],
    name: 'x_snc_code_graph_h.reuse.suggest_prior_extensions',
    type: 'boolean',
    value: true,
    description:
        'Not active in Proto 1. Suggest boundary extensions confirmed in prior runs (user still confirms each one). Allowed: true | false. Default: true.',
    roles: { read: [analystRole], write: [adminRole] },
})

// ---------------------------------------------------------------- Retention
export const propRetentionDetailMonths = Property({
    $id: Now.ID['prop_retention_detail_months'],
    name: 'x_snc_code_graph_h.retention.detail_months',
    type: 'integer',
    value: 6,
    description:
        'Not active in Proto 1. Months to keep run detail (nodes, jumps, triggers) before clean-up. Allowed range: 1-36 (clamped). Default: 6.',
    roles: { read: [analystRole], write: [adminRole] },
})

export const propRetentionEvidenceMonths = Property({
    $id: Now.ID['prop_retention_evidence_months'],
    name: 'x_snc_code_graph_h.retention.evidence_months',
    type: 'integer',
    value: 3,
    description:
        'Not active in Proto 1. Months to keep runtime log evidence and masked samples. Allowed range: 1-24 (clamped). Default: 3.',
    roles: { read: [analystRole], write: [adminRole] },
})

// ---------------------------------------------------------------- Info
export const propRulebookVersion = Property({
    $id: Now.ID['prop_rulebook_version'],
    name: 'x_snc_code_graph_h.rulebook.version',
    type: 'string',
    value: '1.0',
    description:
        'READ-ONLY (informational): rulebook version, set by the application release. Do not change manually; it is stamped on every request and settings snapshot. Default: 1.0.',
    roles: { read: [analystRole], write: [adminRole] },
})

// ---------------------------------------------------------------- Properties page category
export const propertyCategory = Record({
    $id: Now.ID['prop_category_code_graph'],
    table: 'sys_properties_category',
    data: {
        name: 'Code Graph Health Scan Proto 1',
        title: 'Code Graph Health Scan Proto 1 Properties',
    },
})

Record({
    $id: Now.ID['prop_cat_m2m_stops_profile'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propStopsProfile, order: 100 },
})
Record({
    $id: Now.ID['prop_cat_m2m_stops_allowed_modes'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propStopsAllowedModes, order: 110 },
})
Record({
    $id: Now.ID['prop_cat_m2m_stops_pause_on_internal_jump'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propStopsPauseOnInternalJump, order: 120 },
})
Record({
    $id: Now.ID['prop_cat_m2m_stops_checkpoint_every_n_jumps'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propStopsCheckpointEveryNJumps, order: 130 },
})
Record({
    $id: Now.ID['prop_cat_m2m_stops_pause_on_loop_trigger'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propStopsPauseOnLoopTrigger, order: 140 },
})
Record({
    $id: Now.ID['prop_cat_m2m_stops_pause_on_high_finding'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propStopsPauseOnHighFinding, order: 150 },
})
Record({
    $id: Now.ID['prop_cat_m2m_limits_max_depth'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLimitsMaxDepth, order: 200 },
})
Record({
    $id: Now.ID['prop_cat_m2m_limits_max_nodes'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLimitsMaxNodes, order: 210 },
})
Record({
    $id: Now.ID['prop_cat_m2m_limits_max_functions_per_si'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLimitsMaxFunctionsPerSi, order: 220 },
})
Record({
    $id: Now.ID['prop_cat_m2m_limits_max_entry_points'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLimitsMaxEntryPoints, order: 230 },
})
Record({
    $id: Now.ID['prop_cat_m2m_limits_max_boundary_extensions'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLimitsMaxBoundaryExtensions, order: 240 },
})
Record({
    $id: Now.ID['prop_cat_m2m_limits_max_runs_per_request'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLimitsMaxRunsPerRequest, order: 250 },
})
Record({
    $id: Now.ID['prop_cat_m2m_limits_max_run_seconds'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLimitsMaxRunSeconds, order: 260 },
})
Record({
    $id: Now.ID['prop_cat_m2m_limits_max_requests_per_user_app_day'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLimitsMaxRequestsPerUserAppDay, order: 270 },
})
Record({
    $id: Now.ID['prop_cat_m2m_limits_suggestion_list_size'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLimitsSuggestionListSize, order: 280 },
})
Record({
    $id: Now.ID['prop_cat_m2m_logs_enabled'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLogsEnabled, order: 300 },
})
Record({
    $id: Now.ID['prop_cat_m2m_logs_max_window_days'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLogsMaxWindowDays, order: 310 },
})
Record({
    $id: Now.ID['prop_cat_m2m_logs_sources'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLogsSources, order: 320 },
})
Record({
    $id: Now.ID['prop_cat_m2m_logs_max_sample_rows'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propLogsMaxSampleRows, order: 330 },
})
Record({
    $id: Now.ID['prop_cat_m2m_security_cross_team_summary'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propSecurityCrossTeamSummary, order: 400 },
})
Record({
    $id: Now.ID['prop_cat_m2m_security_elevated_log_metrics'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propSecurityElevatedLogMetrics, order: 410 },
})
Record({
    $id: Now.ID['prop_cat_m2m_reuse_enabled'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propReuseEnabled, order: 500 },
})
Record({
    $id: Now.ID['prop_cat_m2m_reuse_baseline_max_age_days'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propReuseBaselineMaxAgeDays, order: 510 },
})
Record({
    $id: Now.ID['prop_cat_m2m_reuse_suggest_prior_assertions'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propReuseSuggestPriorAssertions, order: 520 },
})
Record({
    $id: Now.ID['prop_cat_m2m_reuse_suggest_prior_extensions'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propReuseSuggestPriorExtensions, order: 530 },
})
Record({
    $id: Now.ID['prop_cat_m2m_retention_detail_months'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propRetentionDetailMonths, order: 600 },
})
Record({
    $id: Now.ID['prop_cat_m2m_retention_evidence_months'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propRetentionEvidenceMonths, order: 610 },
})
Record({
    $id: Now.ID['prop_cat_m2m_rulebook_version'],
    table: 'sys_properties_category_m2m',
    data: { category: propertyCategory, property: propRulebookVersion, order: 700 },
})
