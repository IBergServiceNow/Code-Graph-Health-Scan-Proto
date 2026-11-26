import { Table, StringColumn, MultiLineTextColumn, ChoiceColumn, BooleanColumn } from '@servicenow/sdk/core'

export const x_snc_code_graph_h_rule = Table({
    name: 'x_snc_code_graph_h_rule',
    label: 'Performance Rule',
    display: 'rule_id',
    schema: {
        rule_id: StringColumn({ label: 'Rule ID', maxLength: 40, mandatory: true, unique: true }),
        name: StringColumn({ label: 'Name', maxLength: 200 }),
        description: MultiLineTextColumn({ label: 'Description', maxLength: 4000 }),
        category: ChoiceColumn({
            label: 'Category',
            dropdown: 'dropdown_with_none',
            choices: {
                local: { label: 'Local', sequence: 10 },
                path: { label: 'Path', sequence: 20 },
                runtime: { label: 'Runtime', sequence: 30 },
            },
        }),
        default_severity: ChoiceColumn({
            label: 'Default Severity',
            dropdown: 'dropdown_with_none',
            choices: {
                high: { label: 'High', sequence: 10 },
                medium: { label: 'Medium', sequence: 20 },
                low: { label: 'Low', sequence: 30 },
                info: { label: 'Info', sequence: 40 },
            },
        }),
        improvement_template: MultiLineTextColumn({ label: 'Improvement Template', maxLength: 8000 }),
        active: BooleanColumn({ label: 'Active', default: true }),
        catalogue_version: StringColumn({ label: 'Catalogue Version', maxLength: 40 }),
    },
})
