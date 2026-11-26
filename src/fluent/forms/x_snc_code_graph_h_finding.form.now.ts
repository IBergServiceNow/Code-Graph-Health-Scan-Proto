import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_finding',
    view: default_view,
    sections: [
        {
            caption: 'Finding',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'run', type: 'table_field' },
                        { field: 'node', type: 'table_field' },
                        { field: 'trigger_point', type: 'table_field' },
                        { field: 'rule', type: 'table_field' },
                        { field: 'line', type: 'table_field' },
                        { field: 'finding_key', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'severity', type: 'table_field' },
                        { field: 'confidence', type: 'table_field' },
                        { field: 'runtime_status', type: 'table_field' },
                        { field: 'diff_status', type: 'table_field' },
                        { field: 'decision', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [
                        { field: 'snippet', type: 'table_field' },
                        { field: 'problem', type: 'table_field' },
                        { field: 'impact', type: 'table_field' },
                        { field: 'improvement', type: 'table_field' },
                        { field: 'suggested_code', type: 'table_field' },
                    ],
                },
            ],
        },
    ],
})
