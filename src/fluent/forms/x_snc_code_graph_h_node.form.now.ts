import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_node',
    view: default_view,
    sections: [
        {
            caption: 'Graph Node',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'run', type: 'table_field' },
                        { field: 'artefact_table', type: 'table_field' },
                        { field: 'artefact', type: 'table_field' },
                        { field: 'artefact_name', type: 'table_field' },
                        { field: 'function_name', type: 'table_field' },
                        { field: 'field_name', type: 'table_field' },
                        { field: 'node_type', type: 'table_field' },
                        { field: 'worst_severity', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'scope', type: 'table_field' },
                        { field: 'line_start', type: 'table_field' },
                        { field: 'line_end', type: 'table_field' },
                        { field: 'depth', type: 'table_field' },
                        { field: 'code_fingerprint', type: 'table_field' },
                        { field: 'artefact_updated_on', type: 'table_field' },
                        { field: 'reused_from_run', type: 'table_field' },
                    ],
                },
            ],
        },
    ],
})
