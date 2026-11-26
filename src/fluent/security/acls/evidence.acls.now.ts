import '@servicenow/sdk/global'
import { Acl } from '@servicenow/sdk/core'
import { adminRole, viewerRole } from '../roles.now'

export const evidenceReadAcl = Acl({
    $id: Now.ID['acl_evidence_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_evidence',
    operation: 'read',
    roles: [viewerRole],
    script: `answer = new x_snc_code_graph_h.CGHPSecurity().canSeeChildOfRun(current);`,
    description: 'Viewers can read runtime evidence of runs visible to their team (masked sample excluded).',
    localOrExisting: 'Existing',
})

export const evidenceCreateAcl = Acl({
    $id: Now.ID['acl_evidence_create'],
    type: 'record',
    table: 'x_snc_code_graph_h_evidence',
    operation: 'create',
    roles: [adminRole],
    description: 'Runtime evidence is engine-owned (written by server code); interactive create limited to admins.',
    localOrExisting: 'Existing',
})

export const evidenceWriteAcl = Acl({
    $id: Now.ID['acl_evidence_write'],
    type: 'record',
    table: 'x_snc_code_graph_h_evidence',
    operation: 'write',
    roles: [adminRole],
    script: `answer = false;`,
    adminOverrides: false,
    description: 'Engine-owned record: written by server code only (S3).',
    localOrExisting: 'Existing',
})

export const evidenceDeleteAcl = Acl({
    $id: Now.ID['acl_evidence_delete'],
    type: 'record',
    table: 'x_snc_code_graph_h_evidence',
    operation: 'delete',
    roles: [adminRole],
    description: 'Only application admins can delete runtime evidence.',
    localOrExisting: 'Existing',
})

export const evidenceMaskedSampleReadAcl = Acl({
    $id: Now.ID['acl_evidence_masked_sample_read'],
    type: 'record',
    table: 'x_snc_code_graph_h_evidence',
    field: 'masked_sample',
    operation: 'read',
    roles: [adminRole],
    description: 'Masked log samples are visible to application admins only.',
    localOrExisting: 'Existing',
})
