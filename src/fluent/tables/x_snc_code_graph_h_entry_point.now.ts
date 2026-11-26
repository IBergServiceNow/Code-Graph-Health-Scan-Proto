import { Table, ReferenceColumn, StringColumn, ChoiceColumn, IntegerColumn } from '@servicenow/sdk/core'

export const x_snc_code_graph_h_entry_point = Table({
    name: 'x_snc_code_graph_h_entry_point',
    label: 'Entry Point',
    display: 'field_name',
    schema: {
        request: ReferenceColumn({
            label: 'Analysis Request',
            referenceTable: 'x_snc_code_graph_h_request',
            mandatory: true,
        }),
        field_name: StringColumn({ label: 'Field Name', maxLength: 80, mandatory: true }),
        function_name: StringColumn({ label: 'Function Name', maxLength: 200 }),
        language: ChoiceColumn({
            label: 'Language',
            dropdown: 'dropdown_with_none',
            choices: {
                server: { label: 'Server', sequence: 10 },
                client: { label: 'Client', sequence: 20 },
            },
        }),
        role: ChoiceColumn({
            label: 'Role',
            dropdown: 'dropdown_with_none',
            choices: {
                condition: { label: 'Condition', sequence: 10 },
                body: { label: 'Body', sequence: 20 },
            },
        }),
        ep_order: IntegerColumn({ label: 'Order' }),
    },
})
