import { Table, ReferenceColumn, BooleanColumn } from '@servicenow/sdk/core'

export const x_snc_code_graph_h_app_team = Table({
    name: 'x_snc_code_graph_h_app_team',
    label: 'Application Team',
    schema: {
        application: ReferenceColumn({ label: 'Application', referenceTable: 'sys_scope', mandatory: true }),
        team: ReferenceColumn({ label: 'Team', referenceTable: 'sys_user_group', mandatory: true }),
        active: BooleanColumn({ label: 'Active', default: true }),
    },
})
