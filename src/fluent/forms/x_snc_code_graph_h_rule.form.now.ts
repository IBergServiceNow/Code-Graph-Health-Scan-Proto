import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_rule',
    view: default_view,
    sections: [
        {
            caption: 'Performance Rule',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'rule_id', type: 'table_field' },
                        { field: 'name', type: 'table_field' },
                        { field: 'category', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'default_severity', type: 'table_field' },
                        { field: 'catalogue_version', type: 'table_field' },
                        { field: 'active', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [
                        { field: 'description', type: 'table_field' },
                        { field: 'improvement_template', type: 'table_field' },
                    ],
                },
            ],
        },
    ],
})
