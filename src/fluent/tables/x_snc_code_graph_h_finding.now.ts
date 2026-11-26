import {
    Table,
    ReferenceColumn,
    ChoiceColumn,
    IntegerColumn,
    StringColumn,
    MultiLineTextColumn,
} from '@servicenow/sdk/core'

export const x_snc_code_graph_h_finding = Table({
    name: 'x_snc_code_graph_h_finding',
    label: 'Finding',
    display: 'finding_key',
    index: [{ element: 'finding_key', unique: false }],
    schema: {
        run: ReferenceColumn({
            label: 'Analysis Run',
            referenceTable: 'x_snc_code_graph_h_run',
            mandatory: true,
        }),
        node: ReferenceColumn({ label: 'Graph Node', referenceTable: 'x_snc_code_graph_h_node' }),
        trigger_point: ReferenceColumn({ label: 'Trigger Point', referenceTable: 'x_snc_code_graph_h_trigger' }),
        rule: ReferenceColumn({ label: 'Rule', referenceTable: 'x_snc_code_graph_h_rule' }),
        severity: ChoiceColumn({
            label: 'Severity',
            dropdown: 'dropdown_with_none',
            choices: {
                high: { label: 'High', sequence: 10 },
                medium: { label: 'Medium', sequence: 20 },
                low: { label: 'Low', sequence: 30 },
                info: { label: 'Info', sequence: 40 },
            },
        }),
        line: IntegerColumn({ label: 'Line' }),
        snippet: StringColumn({ label: 'Snippet', maxLength: 1000 }),
        problem: MultiLineTextColumn({ label: 'Problem', maxLength: 4000 }),
        impact: MultiLineTextColumn({ label: 'Impact', maxLength: 4000 }),
        improvement: MultiLineTextColumn({ label: 'Improvement', maxLength: 4000 }),
        suggested_code: MultiLineTextColumn({ label: 'Suggested Code', maxLength: 8000 }),
        confidence: ChoiceColumn({
            label: 'Confidence',
            dropdown: 'dropdown_with_none',
            choices: {
                certain: { label: 'Certain', sequence: 10 },
                likely: { label: 'Likely', sequence: 20 },
            },
        }),
        runtime_status: ChoiceColumn({
            label: 'Runtime Status',
            dropdown: 'dropdown_with_none',
            choices: {
                confirmed: { label: 'Confirmed', sequence: 10 },
                not_observed: { label: 'Not Observed', sequence: 20 },
                runtime_only: { label: 'Runtime Only', sequence: 30 },
            },
        }),
        finding_key: StringColumn({ label: 'Finding Key', maxLength: 200 }),
        diff_status: ChoiceColumn({
            label: 'Diff Status',
            dropdown: 'dropdown_with_none',
            choices: {
                new: { label: 'New', sequence: 10 },
                resolved: { label: 'Resolved', sequence: 20 },
                changed: { label: 'Changed', sequence: 30 },
                unchanged: { label: 'Unchanged', sequence: 40 },
                not_compared: { label: 'Not Compared', sequence: 50 },
            },
        }),
        decision: ReferenceColumn({ label: 'Decision', referenceTable: 'x_snc_code_graph_h_decision' }),
    },
})
