import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { analystRole, viewerRole } from '../roles.now'

const EDIT_SCRIPT = `answer = new x_snc_code_graph_h.CGHPSecurity().canEditEntryPoint(current);`

export const entryPointCreateAcl = Acl({
    $id: Now.ID['acl_entry_point_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_entry_point',
    operation: 'create',
    roles: [analystRole],
    script: EDIT_SCRIPT,
    description: 'Analysts can add entry points only while the parent request is draft and editable by them.',
    localOrExisting: 'Existing',
})

export const entryPointReadAcl = Acl({
    $id: Now.ID['acl_entry_point_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_entry_point',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeRequest(current.request);`,
    description: 'Viewers can read entry points of requests visible to their team.',
    localOrExisting: 'Existing',
})

export const entryPointWriteAcl = Acl({
    $id: Now.ID['acl_entry_point_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_entry_point',
    operation: 'write',
    roles: [analystRole],
    script: EDIT_SCRIPT,
    description: 'Analysts can edit entry points only while the parent request is draft and editable by them.',
    localOrExisting: 'Existing',
})

export const entryPointDeleteAcl = Acl({
    $id: Now.ID['acl_entry_point_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_entry_point',
    operation: 'delete',
    roles: [analystRole],
    script: EDIT_SCRIPT,
    description: 'Analysts can remove entry points only while the parent request is draft and editable by them.',
    localOrExisting: 'Existing',
})
