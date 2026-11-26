import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_request',
    view: default_view,
    sections: [
        {
            caption: 'Analysis Request',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'number', type: 'table_field' },
                        { field: 'short_description', type: 'table_field' },
                        { field: 'state', type: 'table_field' },
                        { field: 'application', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'assignment_group', type: 'table_field' },
                        { field: 'assigned_to', type: 'table_field' },
                        { field: 'opened_by', type: 'table_field' },
                        { field: 'opened_at', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [{ field: 'description', type: 'table_field' }],
                },
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'artefact_type', type: 'table_field' },
                        { field: 'artefact_table', type: 'table_field' },
                        { field: 'artefact', type: 'table_field' },
                        { field: 'mode', type: 'table_field' },
                        { field: 'analysis_status', type: 'table_field' },
                        { field: 'scope_policy', type: 'table_field' },
                        { field: 'max_depth', type: 'table_field' },
                        { field: 'max_nodes', type: 'table_field' },
                        { field: 'log_window_days', type: 'table_field' },
                        { field: 'rulebook_version', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'latest_run', type: 'table_field' },
                        { field: 'baseline_run', type: 'table_field' },
                        { field: 'follow_up_of', type: 'table_field' },
                        { field: 'blocked_attempts', type: 'table_field' },
                        { field: 'findings_high', type: 'table_field' },
                        { field: 'findings_medium', type: 'table_field' },
                        { field: 'findings_low', type: 'table_field' },
                        { field: 'findings_confirmed', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [{ field: 'settings_snapshot', type: 'table_field' }],
                },
            ],
        },
    ],
})
