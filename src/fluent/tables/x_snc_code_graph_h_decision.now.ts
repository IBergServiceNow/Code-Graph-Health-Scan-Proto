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
    index: [{ element: 'finding_key', unique: false }],
    schema: {
        team: ReferenceColumn({ label: 'Team', referenceTable: 'sys_user_group', mandatory: true }),
        finding_key: StringColumn({ label: 'Finding Key', maxLength: 200, mandatory: true }),
        rule: ReferenceColumn({ label: 'Rule', referenceTable: 'x_snc_code_graph_h_rule' }),
        artefact_table: TableNameColumn({ label: 'Artefact Table' }),
        artefact: DocumentIdColumn({ label: 'Artefact', dependent: 'artefact_table' }),
        decision: ChoiceColumn({
            label: 'Decision',
            dropdown: 'dropdown_with_none',
            choices: {
                accepted: { label: 'Accepted', sequence: 10 },
                ignored: { label: 'Ignored', sequence: 20 },
                fixed: { label: 'Fixed', sequence: 30 },
            },
        }),
        reason: StringColumn({ label: 'Reason', maxLength: 1000 }),
        decided_by: ReferenceColumn({ label: 'Decided By', referenceTable: 'sys_user' }),
        active: BooleanColumn({ label: 'Active', default: true }),
    },
})
