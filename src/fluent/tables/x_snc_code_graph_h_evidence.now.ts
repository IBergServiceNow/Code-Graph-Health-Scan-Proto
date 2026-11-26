import {
    Table,
    ReferenceColumn,
    TableNameColumn,
    DocumentIdColumn,
    ChoiceColumn,
    DecimalColumn,
    IntegerColumn,
    DateTimeColumn,
    JsonColumn,
} from '@servicenow/sdk/core'

export const x_snc_code_graph_h_evidence = Table({
    name: 'x_snc_code_graph_h_evidence',
    label: 'Runtime Evidence',
    schema: {
        run: ReferenceColumn({
            label: 'Analysis Run',
            referenceTable: 'x_snc_code_graph_h_run',
            mandatory: true,
        }),
        node: ReferenceColumn({ label: 'Graph Node', referenceTable: 'x_snc_code_graph_h_node' }),
        trigger_point: ReferenceColumn({ label: 'Trigger Point', referenceTable: 'x_snc_code_graph_h_trigger' }),
        source_table: TableNameColumn({ label: 'Source Table' }),
        source_record: DocumentIdColumn({ label: 'Source Record', dependent: 'source_table' }),
        confidence: ChoiceColumn({
            label: 'Confidence',
            dropdown: 'dropdown_with_none',
            choices: {
                exact: { label: 'Exact', sequence: 10 },
                strong: { label: 'Strong', sequence: 20 },
                likely: { label: 'Likely', sequence: 30 },
                weak: { label: 'Weak', sequence: 40 },
            },
        }),
        avg_ms: DecimalColumn({ label: 'Average (ms)', scale: 2 }),
        max_ms: DecimalColumn({ label: 'Max (ms)', scale: 2 }),
        hit_count: IntegerColumn({ label: 'Hit Count' }),
        br_time_ms: DecimalColumn({ label: 'BR Time (ms)', scale: 2 }),
        br_count: IntegerColumn({ label: 'BR Count' }),
        sql_time_ms: DecimalColumn({ label: 'SQL Time (ms)', scale: 2 }),
        error_count: IntegerColumn({ label: 'Error Count' }),
        window_start: DateTimeColumn({ label: 'Window Start' }),
        window_end: DateTimeColumn({ label: 'Window End' }),
        masked_sample: JsonColumn({ label: 'Masked Sample', maxLength: 65000 }),
    },
})
