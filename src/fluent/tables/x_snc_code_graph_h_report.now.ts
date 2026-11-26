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
            maxLength: 32,
        }),
        version: IntegerColumn({ label: 'Version', maxLength: 40 }),
        status: ChoiceColumn({
            label: 'Status',
            default: 'draft',
            dropdown: 'dropdown_without_none',
            choices: {
                draft: { label: 'Draft', sequence: 10 },
                frozen: { label: 'Frozen', sequence: 20 },
            },
            maxLength: 40,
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
            maxLength: 40,
        }),
        content: HtmlColumn({ label: 'Content', maxLength: 1000000 }),
        graph_snapshot: JsonColumn({ label: 'Graph Snapshot', maxLength: 1000000 }),
        generated_on: DateTimeColumn({ label: 'Generated On', maxLength: 40 }),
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
            element: 'run',
        },
    ],
})
