import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, viewerRole } from '../roles.now'

export const trigBrReadAcl = Acl({
    $id: Now.ID['acl_trig_br_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_trig_br',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeTriggeredBr(current);`,
    description:
        'Viewers can read triggered business rules whose trigger point belongs to a run visible to their team.',
    localOrExisting: 'Existing',
})

export const trigBrCreateAcl = Acl({
    $id: Now.ID['acl_trig_br_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_trig_br',
    operation: 'create',
    roles: [adminRole],
    description:
        'Triggered business rules are engine-owned (written by server code); interactive create limited to admins.',
    localOrExisting: 'Existing',
})

export const trigBrWriteAcl = Acl({
    $id: Now.ID['acl_trig_br_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_trig_br',
    operation: 'write',
    roles: [adminRole],
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned record: written by server code only (S3).',
    localOrExisting: 'Existing',
})

export const trigBrDeleteAcl = Acl({
    $id: Now.ID['acl_trig_br_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_trig_br',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete triggered business rule records.',
    localOrExisting: 'Existing',
})
