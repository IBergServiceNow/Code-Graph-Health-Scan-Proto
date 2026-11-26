import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, viewerRole } from '../roles.now'

export const jumpReadAcl = Acl({
    $id: Now.ID['acl_jump_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_jump',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeChildOfRun(current);`,
    description: 'Viewers can read graph jumps of runs visible to their team.',
    localOrExisting: 'Existing',
})

export const jumpCreateAcl = Acl({
    $id: Now.ID['acl_jump_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_jump',
    operation: 'create',
    roles: [adminRole],
    description: 'Jumps are engine-owned (written by server code); interactive create limited to admins.',
    localOrExisting: 'Existing',
})

export const jumpWriteAcl = Acl({
    $id: Now.ID['acl_jump_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_jump',
    operation: 'write',
    roles: [adminRole],
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned record: written by server code only (S3).',
    localOrExisting: 'Existing',
})

export const jumpDeleteAcl = Acl({
    $id: Now.ID['acl_jump_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_jump',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete jumps.',
    localOrExisting: 'Existing',
})
