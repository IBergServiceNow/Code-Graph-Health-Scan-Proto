import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_trig_br',
    view: default_view,
    sections: [
        {
            caption: 'Triggered Business Rule',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'trigger_point', type: 'table_field' },
                        { field: 'business_rule', type: 'table_field' },
                        { field: 'br_table', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'when_run', type: 'table_field' },
                        { field: 'br_order', type: 'table_field' },
                        { field: 'likelihood', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [{ field: 'condition_text', type: 'table_field' }],
                },
            ],
        },
    ],
})
