import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, viewerRole } from '../roles.now'

export const nodeReadAcl = Acl({
    $id: Now.ID['acl_node_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_node',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeChildOfRun(current);`,
    description: 'Viewers can read graph nodes of runs visible to their team.',
    localOrExisting: 'Existing',
})

export const nodeCreateAcl = Acl({
    $id: Now.ID['acl_node_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_node',
    operation: 'create',
    roles: [adminRole],
    description: 'Graph nodes are engine-owned (written by server code); interactive create limited to admins.',
    localOrExisting: 'Existing',
})

export const nodeWriteAcl = Acl({
    $id: Now.ID['acl_node_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_node',
    operation: 'write',
    roles: [adminRole],
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned record: written by server code only (S3).',
    localOrExisting: 'Existing',
})

export const nodeDeleteAcl = Acl({
    $id: Now.ID['acl_node_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_node',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete graph nodes.',
    localOrExisting: 'Existing',
})
