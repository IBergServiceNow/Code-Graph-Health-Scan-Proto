import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, viewerRole } from '../roles.now'

export const ruleReadAcl = Acl({
    $id: Now.ID['acl_rule_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_rule',
    operation: 'read',
    roles: [viewerRole],
    description: 'All application users (viewer and above) can read the rule catalogue.',
    localOrExisting: 'Existing',
})

export const ruleCreateAcl = Acl({
    $id: Now.ID['acl_rule_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_rule',
    operation: 'create',
    roles: [adminRole],
    description: 'Only application admins can add rules to the catalogue.',
    localOrExisting: 'Existing',
})

export const ruleWriteAcl = Acl({
    $id: Now.ID['acl_rule_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_rule',
    operation: 'write',
    roles: [adminRole],
    description: 'Only application admins can edit catalogue rules.',
    localOrExisting: 'Existing',
})

export const ruleDeleteAcl = Acl({
    $id: Now.ID['acl_rule_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_rule',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete catalogue rules.',
    localOrExisting: 'Existing',
})
