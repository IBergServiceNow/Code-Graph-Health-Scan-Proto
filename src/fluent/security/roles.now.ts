import '@servicenow/sdk/global'
import { Role } from '@servicenow/sdk/core'

export const viewerRole = Role({
    name: 'x_snc_code_graph_h.viewer',
    description: 'Code Graph Health Scan viewer: read analysis requests, runs, findings and reports of own teams.',
    federatedId: 'OUfJtapda9KbFoYGDBTLw3XAlTlwH1wEJTxkyW+oCR0=',
})

export const analystRole = Role({
    name: 'x_snc_code_graph_h.analyst',
    description:
        'Code Graph Health Scan analyst: create and edit own analysis requests and draft entry points. Contains viewer.',
    containsRoles: [viewerRole],
    federatedId: 'pGZXYZfdLpBnivoseDjxPnEjmd8Da/9rfadFr3BQdKI=',
})

export const leadRole = Role({
    name: 'x_snc_code_graph_h.lead',
    description:
        'Code Graph Health Scan team lead: edit team requests in any status and record finding decisions for own teams. Contains analyst.',
    containsRoles: [analystRole],
    federatedId: 'tiKW57wclJ/hzl4zaOjvqPKQhErsS9lV+i4HIgrZI5Y=',
})

export const adminRole = Role({
    name: 'x_snc_code_graph_h.admin',
    description:
        'Code Graph Health Scan administrator: full access to all teams, engine-owned records, rules, app teams and masked samples. Contains lead.',
    containsRoles: [leadRole],
    federatedId: 'vbKbiJtoA8moOdOEc+9GOnmbG4pDbv6ymX32SUsgL0o=',
})
