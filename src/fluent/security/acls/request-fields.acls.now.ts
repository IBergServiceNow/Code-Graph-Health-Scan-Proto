import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'

// T1 (S3): engine-owned fields of the Analysis Request are written by server code only
// (plain GlideRecord in CGHPEngine / CGHPRulebook / business rules), never by users.

export const requestLatestRunWriteAcl = Acl({
    $id: Now.ID['acl_request_field_latest_run_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    field: 'latest_run',
    operation: 'write',
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned field: written by server code only (S3).',
    localOrExisting: 'Existing',
    roles: ['snc_internal'],
})

export const requestFindingsHighWriteAcl = Acl({
    $id: Now.ID['acl_request_field_findings_high_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    field: 'findings_high',
    operation: 'write',
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned field: written by server code only (S3).',
    localOrExisting: 'Existing',
    roles: ['snc_internal'],
})

export const requestFindingsMediumWriteAcl = Acl({
    $id: Now.ID['acl_request_field_findings_medium_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    field: 'findings_medium',
    operation: 'write',
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned field: written by server code only (S3).',
    localOrExisting: 'Existing',
    roles: ['snc_internal'],
})

export const requestFindingsLowWriteAcl = Acl({
    $id: Now.ID['acl_request_field_findings_low_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    field: 'findings_low',
    operation: 'write',
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned field: written by server code only (S3).',
    localOrExisting: 'Existing',
    roles: ['snc_internal'],
})

export const requestFindingsConfirmedWriteAcl = Acl({
    $id: Now.ID['acl_request_field_findings_confirmed_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    field: 'findings_confirmed',
    operation: 'write',
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned field: written by server code only (S3).',
    localOrExisting: 'Existing',
    roles: ['snc_internal'],
})

export const requestSettingsSnapshotWriteAcl = Acl({
    $id: Now.ID['acl_request_field_settings_snapshot_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    field: 'settings_snapshot',
    operation: 'write',
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned field: written by server code only (S3).',
    localOrExisting: 'Existing',
    roles: ['snc_internal'],
})

export const requestRulebookVersionWriteAcl = Acl({
    $id: Now.ID['acl_request_field_rulebook_version_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    field: 'rulebook_version',
    operation: 'write',
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned field: written by server code only (S3).',
    localOrExisting: 'Existing',
    roles: ['snc_internal'],
})

export const requestBlockedAttemptsWriteAcl = Acl({
    $id: Now.ID['acl_request_field_blocked_attempts_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    field: 'blocked_attempts',
    operation: 'write',
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned field: written by server code only (S3).',
    localOrExisting: 'Existing',
    roles: ['snc_internal'],
})
