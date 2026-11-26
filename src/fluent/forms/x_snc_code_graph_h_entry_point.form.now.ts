import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_entry_point',
    view: default_view,
    sections: [
        {
            caption: 'Entry Point',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'request', type: 'table_field' },
                        { field: 'field_name', type: 'table_field' },
                        { field: 'function_name', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'language', type: 'table_field' },
                        { field: 'role', type: 'table_field' },
                        { field: 'ep_order', type: 'table_field' },
                    ],
                },
            ],
        },
    ],
})
