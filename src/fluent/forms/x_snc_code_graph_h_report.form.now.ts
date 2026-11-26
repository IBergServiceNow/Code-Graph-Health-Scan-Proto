import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_report',
    view: default_view,
    sections: [
        {
            caption: 'Report',
            content: [
                {
                    layout: 'one-column',
                    elements: [
                        { field: 'run', type: 'table_field' },
                        { field: 'version', type: 'table_field' },
                        { field: 'status', type: 'table_field' },
                        { field: 'variant', type: 'table_field' },
                        { field: 'generated_on', type: 'table_field' },
                        {
                            field: 'content',
                            type: 'table_field',
                        },
                        {
                            field: 'graph_snapshot',
                            type: 'table_field',
                        },
                    ],
                },
            ],
        },
    ],
})
