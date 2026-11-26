import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_evidence',
    view: default_view,
    sections: [
        {
            caption: 'Runtime Evidence',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'run', type: 'table_field' },
                        { field: 'node', type: 'table_field' },
                        { field: 'trigger_point', type: 'table_field' },
                        { field: 'source_table', type: 'table_field' },
                        { field: 'source_record', type: 'table_field' },
                        { field: 'confidence', type: 'table_field' },
                        { field: 'window_start', type: 'table_field' },
                        { field: 'window_end', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'avg_ms', type: 'table_field' },
                        { field: 'max_ms', type: 'table_field' },
                        { field: 'hit_count', type: 'table_field' },
                        { field: 'br_time_ms', type: 'table_field' },
                        { field: 'br_count', type: 'table_field' },
                        { field: 'sql_time_ms', type: 'table_field' },
                        { field: 'error_count', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [{ field: 'masked_sample', type: 'table_field' }],
                },
            ],
        },
    ],
})
