import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, viewerRole } from '../roles.now'

export const interactionReadAcl = Acl({
    $id: Now.ID['acl_interaction_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_interaction',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeRequest(current.request);`,
    description: 'Viewers can read the interaction trail of requests visible to their team.',
    localOrExisting: 'Existing',
})

export const interactionCreateAcl = Acl({
    $id: Now.ID['acl_interaction_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_interaction',
    operation: 'create',
    roles: [adminRole],
    description: 'Interactions are written by the engine (server code). Interactive create limited to admins.',
    localOrExisting: 'Existing',
})

export const interactionWriteAcl = Acl({
    $id: Now.ID['acl_interaction_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_interaction',
    operation: 'write',
    roles: [adminRole],
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Interactions are append-only: no user (including admins) may modify an existing interaction.',
    localOrExisting: 'Existing',
})

export const interactionDeleteAcl = Acl({
    $id: Now.ID['acl_interaction_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_interaction',
    operation: 'delete',
    roles: [adminRole],
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Interactions are append-only; deletion is reserved for the future retention job (server code).',
    localOrExisting: 'Existing',
})
