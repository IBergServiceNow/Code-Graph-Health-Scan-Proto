import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, viewerRole } from '../roles.now'

export const runReadAcl = Acl({
    $id: Now.ID['acl_run_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_run',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeRun(current);`,
    description: 'Viewers can read analysis runs belonging to requests visible to their team.',
    localOrExisting: 'Existing',
})

export const runCreateAcl = Acl({
    $id: Now.ID['acl_run_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_run',
    operation: 'create',
    roles: [adminRole],
    description: 'Runs are engine-owned (written by server code); interactive create limited to admins.',
    localOrExisting: 'Existing',
})

export const runWriteAcl = Acl({
    $id: Now.ID['acl_run_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_run',
    operation: 'write',
    roles: [adminRole],
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned record: written by server code only (S3).',
    localOrExisting: 'Existing',
})

export const runDeleteAcl = Acl({
    $id: Now.ID['acl_run_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_run',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete analysis runs.',
    localOrExisting: 'Existing',
})
