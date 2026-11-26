import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_app_team',
    view: default_view,
    sections: [
        {
            caption: 'Application Team',
            content: [
                {
                    layout: 'one-column',
                    elements: [
                        { field: 'application', type: 'table_field' },
                        { field: 'team', type: 'table_field' },
                        { field: 'active', type: 'table_field' },
                    ],
                },
            ],
        },
    ],
})
