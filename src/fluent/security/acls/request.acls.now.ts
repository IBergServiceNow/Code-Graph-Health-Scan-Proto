import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, analystRole, viewerRole } from '../roles.now'

export const requestCreateAcl = Acl({
    $id: Now.ID['acl_request_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    operation: 'create',
    roles: [analystRole],
    description: 'Analysts (and above) can create analysis requests.',
    localOrExisting: 'Existing',
})

export const requestReadAcl = Acl({
    $id: Now.ID['acl_request_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeRequest(current);`,
    description:
        'Viewers can read requests of their team (assignment group member, opener or assignee); admins see all.',
    localOrExisting: 'Existing',
})

export const requestWriteAcl = Acl({
    $id: Now.ID['acl_request_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    operation: 'write',
    roles: [analystRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canEditRequest(current);`,
    description:
        'Analysts can edit visible requests they opened while not completed/partial/truncated/cancelled; leads and admins can edit any visible request.',
    localOrExisting: 'Existing',
})

export const requestDeleteAcl = Acl({
    $id: Now.ID['acl_request_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_request',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete analysis requests.',
    localOrExisting: 'Existing',
})
