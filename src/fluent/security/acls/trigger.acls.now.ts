import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, viewerRole } from '../roles.now'

export const triggerReadAcl = Acl({
    $id: Now.ID['acl_trigger_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_trigger',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeChildOfRun(current);`,
    description: 'Viewers can read trigger points of runs visible to their team.',
    localOrExisting: 'Existing',
})

export const triggerCreateAcl = Acl({
    $id: Now.ID['acl_trigger_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_trigger',
    operation: 'create',
    roles: [adminRole],
    description: 'Trigger points are engine-owned (written by server code); interactive create limited to admins.',
    localOrExisting: 'Existing',
})

export const triggerWriteAcl = Acl({
    $id: Now.ID['acl_trigger_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_trigger',
    operation: 'write',
    roles: [adminRole],
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned record: written by server code only (S3).',
    localOrExisting: 'Existing',
})

export const triggerDeleteAcl = Acl({
    $id: Now.ID['acl_trigger_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_trigger',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete trigger points.',
    localOrExisting: 'Existing',
})
