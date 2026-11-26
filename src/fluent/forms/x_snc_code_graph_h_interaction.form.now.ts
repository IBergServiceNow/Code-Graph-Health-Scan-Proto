import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_interaction',
    view: default_view,
    sections: [
        {
            caption: 'Interaction',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'request', type: 'table_field' },
                        { field: 'run', type: 'table_field' },
                        { field: 'sequence', type: 'table_field' },
                        { field: 'actor', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'step', type: 'table_field' },
                        { field: 'type', type: 'table_field' },
                        { field: 'rule', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [
                        { field: 'agent_message', type: 'table_field' },
                        { field: 'payload', type: 'table_field' },
                    ],
                },
            ],
        },
    ],
})
