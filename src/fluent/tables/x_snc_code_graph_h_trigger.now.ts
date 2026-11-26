import {
    Table,
    ReferenceColumn,
    IntegerColumn,
    ChoiceColumn,
    TableNameColumn,
    StringColumn,
    BooleanColumn,
} from '@servicenow/sdk/core'

export const x_snc_code_graph_h_trigger = Table({
    name: 'x_snc_code_graph_h_trigger',
    label: 'Trigger Point',
    schema: {
        run: ReferenceColumn({
            label: 'Analysis Run',
            referenceTable: 'x_snc_code_graph_h_run',
            mandatory: true,
            maxLength: 32,
        }),
        node: ReferenceColumn({ label: 'Graph Node', referenceTable: 'x_snc_code_graph_h_node', maxLength: 32 }),
        line: IntegerColumn({ label: 'Line', maxLength: 40 }),
        operation: ChoiceColumn({
            label: 'Operation',
            dropdown: 'dropdown_with_none',
            choices: {
                insert: { label: 'Insert', sequence: 10 },
                update: { label: 'Update', sequence: 20 },
                delete: { label: 'Delete', sequence: 30 },
                query: { label: 'Query', sequence: 40 },
                update_multiple: { label: 'Update Multiple', sequence: 50 },
                delete_multiple: { label: 'Delete Multiple', sequence: 60 },
            },
            maxLength: 40,
        }),
        target_table: TableNameColumn({ label: 'Target Table', maxLength: 80 }),
        parent_tables: StringColumn({ label: 'Parent Tables', maxLength: 1000 }),
        in_loop: BooleanColumn({ label: 'In Loop', default: false, maxLength: 40 }),
        brs_suppressed: BooleanColumn({ label: 'Business Rules Suppressed', default: false, maxLength: 40 }),
        sync_br_count: IntegerColumn({ label: 'Sync BR Count', maxLength: 40 }),
        async_br_count: IntegerColumn({ label: 'Async BR Count', maxLength: 40 }),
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
            element: 'node',
        },
        {
            name: 'index2',
            unique: false,
            element: 'run',
        },
    ],
})
