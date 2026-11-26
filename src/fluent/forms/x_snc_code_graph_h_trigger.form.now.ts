import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_trigger',
    view: default_view,
    sections: [
        {
            caption: 'Trigger Point',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'run', type: 'table_field' },
                        { field: 'node', type: 'table_field' },
                        { field: 'line', type: 'table_field' },
                        { field: 'operation', type: 'table_field' },
                        { field: 'target_table', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'in_loop', type: 'table_field' },
                        { field: 'brs_suppressed', type: 'table_field' },
                        { field: 'sync_br_count', type: 'table_field' },
                        { field: 'async_br_count', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [{ field: 'parent_tables', type: 'table_field' }],
                },
            ],
        },
    ],
})
