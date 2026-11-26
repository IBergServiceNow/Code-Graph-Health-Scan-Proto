import {
    Table,
    ReferenceColumn,
    StringColumn,
    TableNameColumn,
    DocumentIdColumn,
    ChoiceColumn,
    BooleanColumn,
} from '@servicenow/sdk/core'

export const x_snc_code_graph_h_decision = Table({
    name: 'x_snc_code_graph_h_decision',
    label: 'Finding Decision',
    display: 'finding_key',
    index: [
        { element: 'finding_key', unique: false, name: 'index3' },
        {
            name: 'index',
            unique: false,
            element: 'artefact',
        },
        {
            name: 'index2',
            unique: false,
            element: 'decided_by',
        },
        {
            name: 'index4',
            unique: false,
            element: 'rule',
        },
        {
            name: 'index5',
            unique: false,
            element: 'team',
        },
    ],
    schema: {
        team: ReferenceColumn({ label: 'Team', referenceTable: 'sys_user_group', mandatory: true, maxLength: 32 }),
        finding_key: StringColumn({ label: 'Finding Key', maxLength: 200, mandatory: true }),
        rule: ReferenceColumn({ label: 'Rule', referenceTable: 'x_snc_code_graph_h_rule', maxLength: 32 }),
        artefact_table: TableNameColumn({ label: 'Artefact Table', maxLength: 80 }),
        artefact: DocumentIdColumn({ label: 'Artefact', dependent: 'artefact_table', maxLength: 32 }),
        decision: ChoiceColumn({
            label: 'Decision',
            dropdown: 'dropdown_with_none',
            choices: {
                accepted: { label: 'Accepted', sequence: 10 },
                ignored: { label: 'Ignored', sequence: 20 },
                fixed: { label: 'Fixed', sequence: 30 },
            },
            maxLength: 40,
        }),
        reason: StringColumn({ label: 'Reason', maxLength: 1000 }),
        decided_by: ReferenceColumn({ label: 'Decided By', referenceTable: 'sys_user', maxLength: 32 }),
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
})
