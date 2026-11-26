import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_decision',
    view: default_view,
    sections: [
        {
            caption: 'Finding Decision',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'team', type: 'table_field' },
                        { field: 'finding_key', type: 'table_field' },
                        { field: 'rule', type: 'table_field' },
                        { field: 'artefact_table', type: 'table_field' },
                        { field: 'artefact', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'decision', type: 'table_field' },
                        { field: 'decided_by', type: 'table_field' },
                        { field: 'active', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [{ field: 'reason', type: 'table_field' }],
                },
            ],
        },
    ],
})
