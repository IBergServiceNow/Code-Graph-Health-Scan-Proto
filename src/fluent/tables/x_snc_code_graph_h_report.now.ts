import {
    Table,
    ReferenceColumn,
    IntegerColumn,
    ChoiceColumn,
    HtmlColumn,
    JsonColumn,
    DateTimeColumn,
} from '@servicenow/sdk/core'

export const x_snc_code_graph_h_report = Table({
    name: 'x_snc_code_graph_h_report',
    label: 'Report',
    schema: {
        run: ReferenceColumn({
            label: 'Analysis Run',
            referenceTable: 'x_snc_code_graph_h_run',
            mandatory: true,
        }),
        version: IntegerColumn({ label: 'Version' }),
        status: ChoiceColumn({
            label: 'Status',
            default: 'draft',
            dropdown: 'dropdown_without_none',
            choices: {
                draft: { label: 'Draft', sequence: 10 },
                frozen: { label: 'Frozen', sequence: 20 },
            },
        }),
        variant: ChoiceColumn({
            label: 'Variant',
            default: 'team',
            dropdown: 'dropdown_without_none',
            choices: {
                team: { label: 'Team', sequence: 10 },
                admin: { label: 'Admin', sequence: 20 },
                summary: { label: 'Summary', sequence: 30 },
            },
        }),
        content: HtmlColumn({ label: 'Content', maxLength: 1000000 }),
        graph_snapshot: JsonColumn({ label: 'Graph Snapshot', maxLength: 1000000 }),
        generated_on: DateTimeColumn({ label: 'Generated On' }),
    },
})
