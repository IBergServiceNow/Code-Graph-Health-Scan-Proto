import { Table, ReferenceColumn, BooleanColumn } from '@servicenow/sdk/core'

export const x_snc_code_graph_h_app_team = Table({
    name: 'x_snc_code_graph_h_app_team',
    label: 'Application Team',
    schema: {
        application: ReferenceColumn({
            label: 'Application',
            referenceTable: 'sys_scope',
            mandatory: true,
            maxLength: 32,
        }),
        team: ReferenceColumn({ label: 'Team', referenceTable: 'sys_user_group', mandatory: true, maxLength: 32 }),
        active: BooleanColumn({ label: 'Active', default: true, maxLength: 40 }),
    },
    actions: {
        read: true,
        update: true,
        delete: false,
        create: true,
    },
    allowClientScripts: true,
    allowConfiguration: false,
    allowNewFields: true,
    allowUiActions: true,
    allowWebServiceAccess: true,
    index: [
        {
            name: 'index',
            unique: false,
            element: 'application',
        },
        {
            name: 'index2',
            unique: false,
            element: 'team',
        },
    ],
})
