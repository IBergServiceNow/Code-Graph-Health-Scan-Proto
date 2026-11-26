import { Table, ReferenceColumn, ChoiceColumn, IntegerColumn, TableNameColumn, StringColumn } from '@servicenow/sdk/core'

export const x_snc_code_graph_h_trig_br = Table({
    name: 'x_snc_code_graph_h_trig_br',
    label: 'Triggered Business Rule',
    schema: {
        trigger_point: ReferenceColumn({
            label: 'Trigger Point',
            referenceTable: 'x_snc_code_graph_h_trigger',
            mandatory: true,
        }),
        business_rule: ReferenceColumn({ label: 'Business Rule', referenceTable: 'sys_script' }),
        when_run: ChoiceColumn({
            label: 'When',
            dropdown: 'dropdown_with_none',
            choices: {
                before: { label: 'Before', sequence: 10 },
                after: { label: 'After', sequence: 20 },
                async: { label: 'Async', sequence: 30 },
                display: { label: 'Display', sequence: 40 },
            },
        }),
        br_order: IntegerColumn({ label: 'Order' }),
        br_table: TableNameColumn({ label: 'Table' }),
        condition_text: StringColumn({ label: 'Condition Text', maxLength: 1000 }),
        likelihood: ChoiceColumn({
            label: 'Likelihood',
            dropdown: 'dropdown_with_none',
            choices: {
                will_run: { label: 'Will Run', sequence: 10 },
                may_run: { label: 'May Run', sequence: 20 },
            },
        }),
    },
})
