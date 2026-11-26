import {
    Table,
    ReferenceColumn,
    TableNameColumn,
    DocumentIdColumn,
    StringColumn,
    ChoiceColumn,
    IntegerColumn,
    DateTimeColumn,
} from '@servicenow/sdk/core'

export const x_snc_code_graph_h_node = Table({
    name: 'x_snc_code_graph_h_node',
    label: 'Graph Node',
    display: 'artefact_name',
    schema: {
        run: ReferenceColumn({
            label: 'Analysis Run',
            referenceTable: 'x_snc_code_graph_h_run',
            mandatory: true,
        }),
        artefact_table: TableNameColumn({ label: 'Artefact Table' }),
        artefact: DocumentIdColumn({ label: 'Artefact', dependent: 'artefact_table' }),
        artefact_name: StringColumn({ label: 'Artefact Name', maxLength: 200 }),
        function_name: StringColumn({ label: 'Function Name', maxLength: 200 }),
        field_name: StringColumn({ label: 'Field Name', maxLength: 80 }),
        node_type: ChoiceColumn({
            label: 'Node Type',
            dropdown: 'dropdown_with_none',
            choices: {
                analysed: { label: 'Analysed', sequence: 10 },
                boundary: { label: 'Boundary', sequence: 20 },
                unresolved: { label: 'Unresolved', sequence: 30 },
                skipped_by_user: { label: 'Skipped By User', sequence: 40 },
                external: { label: 'External', sequence: 50 },
                reused: { label: 'Reused', sequence: 60 },
                no_access: { label: 'No Access', sequence: 70 },
            },
        }),
        scope: ReferenceColumn({ label: 'Scope', referenceTable: 'sys_scope' }),
        line_start: IntegerColumn({ label: 'Line Start' }),
        line_end: IntegerColumn({ label: 'Line End' }),
        depth: IntegerColumn({ label: 'Depth' }),
        code_fingerprint: StringColumn({ label: 'Code Fingerprint', maxLength: 128 }),
        artefact_updated_on: DateTimeColumn({ label: 'Artefact Updated On' }),
        reused_from_run: ReferenceColumn({ label: 'Reused From Run', referenceTable: 'x_snc_code_graph_h_run' }),
        worst_severity: ChoiceColumn({
            label: 'Worst Severity',
            dropdown: 'dropdown_with_none',
            choices: {
                high: { label: 'High', sequence: 10 },
                medium: { label: 'Medium', sequence: 20 },
                low: { label: 'Low', sequence: 30 },
                info: { label: 'Info', sequence: 40 },
            },
        }),
    },
})
