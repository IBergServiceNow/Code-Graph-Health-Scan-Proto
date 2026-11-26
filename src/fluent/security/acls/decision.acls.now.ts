import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, leadRole, viewerRole } from '../roles.now'

const EDIT_SCRIPT = `answer = new x_snc_code_graph_h.CGHPSecurity().canEditDecision(current);`

export const decisionReadAcl = Acl({
    $id: Now.ID['acl_decision_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_decision',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeDecision(current);`,
    description: 'Viewers can read finding decisions of teams they belong to; admins see all.',
    localOrExisting: 'Existing',
})

export const decisionCreateAcl = Acl({
    $id: Now.ID['acl_decision_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_decision',
    operation: 'create',
    roles: [leadRole],
    script: EDIT_SCRIPT,
    description: 'Leads can record finding decisions for teams they belong to; admins for any team.',
    localOrExisting: 'Existing',
})

export const decisionWriteAcl = Acl({
    $id: Now.ID['acl_decision_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_decision',
    operation: 'write',
    roles: [leadRole],
    script: EDIT_SCRIPT,
    description: 'Leads can update finding decisions for teams they belong to; admins for any team.',
    localOrExisting: 'Existing',
})

export const decisionDeleteAcl = Acl({
    $id: Now.ID['acl_decision_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_decision',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete finding decisions.',
    localOrExisting: 'Existing',
})
