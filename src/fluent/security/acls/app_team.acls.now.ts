import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, viewerRole } from '../roles.now'

export const appTeamReadAcl = Acl({
    $id: Now.ID['acl_app_team_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_app_team',
    operation: 'read',
    roles: [viewerRole],
    description: 'All application users (viewer and above) can read application-to-team mappings.',
    localOrExisting: 'Existing',
})

export const appTeamCreateAcl = Acl({
    $id: Now.ID['acl_app_team_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_app_team',
    operation: 'create',
    roles: [adminRole],
    description: 'Only application admins can create application-to-team mappings.',
    localOrExisting: 'Existing',
})

export const appTeamWriteAcl = Acl({
    $id: Now.ID['acl_app_team_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_app_team',
    operation: 'write',
    roles: [adminRole],
    description: 'Only application admins can edit application-to-team mappings.',
    localOrExisting: 'Existing',
})

export const appTeamDeleteAcl = Acl({
    $id: Now.ID['acl_app_team_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_app_team',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete application-to-team mappings.',
    localOrExisting: 'Existing',
})
