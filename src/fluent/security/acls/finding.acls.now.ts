import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, viewerRole } from '../roles.now'

export const findingReadAcl = Acl({
    $id: Now.ID['acl_finding_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_finding',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeChildOfRun(current);`,
    description: 'Viewers can read findings of runs visible to their team.',
    localOrExisting: 'Existing',
})

export const findingCreateAcl = Acl({
    $id: Now.ID['acl_finding_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_finding',
    operation: 'create',
    roles: [adminRole],
    description: 'Findings are engine-owned (written by server code); interactive create limited to admins.',
    localOrExisting: 'Existing',
})

export const findingWriteAcl = Acl({
    $id: Now.ID['acl_finding_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_finding',
    operation: 'write',
    roles: [adminRole],
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned record: written by server code only (S3).',
    localOrExisting: 'Existing',
})

export const findingDeleteAcl = Acl({
    $id: Now.ID['acl_finding_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_finding',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete findings.',
    localOrExisting: 'Existing',
})
