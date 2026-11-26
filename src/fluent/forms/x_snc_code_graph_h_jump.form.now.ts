import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_jump',
    view: default_view,
    sections: [
        {
            caption: 'Jump',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'run', type: 'table_field' },
                        { field: 'sequence', type: 'table_field' },
                        { field: 'kind', type: 'table_field' },
                        { field: 'from_node', type: 'table_field' },
                        { field: 'to_node', type: 'table_field' },
                        { field: 'line', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'link_type', type: 'table_field' },
                        { field: 'reachability', type: 'table_field' },
                        { field: 'mode_at_jump', type: 'table_field' },
                        { field: 'decision', type: 'table_field' },
                        { field: 'status', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [
                        { field: 'call_expression', type: 'table_field' },
                        { field: 'condition_text', type: 'table_field' },
                    ],
                },
            ],
        },
    ],
})
