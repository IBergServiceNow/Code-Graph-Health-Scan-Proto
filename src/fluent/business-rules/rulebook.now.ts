import '@servicenow/sdk/global'
import { BusinessRule } from '@servicenow/sdk/core'

// C1 - Entry point validation (R2, R3, lock) with tracing of blocked attempts (R11)
export const entryPointRulebookRule = BusinessRule({
    $id: Now.ID['br_entry_point_rulebook'],
    name: 'CGHP Entry Point Rulebook',
    table: 'x_snc_code_graph_h_entry_point',
    when: 'before',
    action: ['insert', 'update'],
    order: 100,
    active: true,
    description:
        'Rulebook R2/R3: entry points must be explicit scripted fields of the selected artefact (named Script Include functions only, no "all", capped by limits.*), only while the request is Draft. Blocked attempts are traced as rule_violation_blocked interactions and counted on the request.',
    script: Now.include('../../server/business-rules/entry-point-rulebook.js'),
})

// C2 - Request insert: rate limit, defaults, rulebook version, stricter-only limits
export const requestDefaultsRule = BusinessRule({
    $id: Now.ID['br_request_defaults_rate_limit'],
    name: 'CGHP Request Defaults And Rate Limit',
    table: 'x_snc_code_graph_h_request',
    when: 'before',
    action: ['insert'],
    order: 100,
    active: true,
    description:
        'On new analysis requests: enforce the per user/application daily rate limit, default the assignment group from the active application team, stamp the rulebook version, force Draft status and clamp requested max_depth/max_nodes to the configured ceilings (R7).',
    script: Now.include('../../server/business-rules/request-defaults-rate-limit.js'),
})

// C3 - Request update: lock after Draft, stricter-only limits, start gate with settings snapshot
export const requestGuardRule = BusinessRule({
    $id: Now.ID['br_request_rulebook_guard'],
    name: 'CGHP Request Rulebook Guard',
    table: 'x_snc_code_graph_h_request',
    when: 'before',
    action: ['update'],
    order: 100,
    active: true,
    description:
        'On request updates: lock artefact/application once the request has left Draft (R3), clamp limits to the ceilings (R7) and gate the start of an analysis (R1/R2/R3/R7/run limit). On a successful start the effective settings snapshot is stored and traced; failures are blocked and traced (R11).',
    script: Now.include('../../server/business-rules/request-rulebook-guard.js'),
})

// C4 - Keep the task state in line with the analysis status
export const requestStateSyncRule = BusinessRule({
    $id: Now.ID['br_request_state_sync'],
    name: 'CGHP Request State Sync',
    table: 'x_snc_code_graph_h_request',
    when: 'before',
    action: ['insert', 'update'],
    order: 200,
    active: true,
    description:
        'Maps analysis_status to the task state when the status changes (or on insert): draft=Open(1), running=Work in Progress(2), awaiting_user=Pending(-5), completed/partial/truncated=Closed Complete(3), cancelled=Closed Incomplete(4).',
    script: Now.include('../../server/business-rules/request-state-sync.js'),
})
