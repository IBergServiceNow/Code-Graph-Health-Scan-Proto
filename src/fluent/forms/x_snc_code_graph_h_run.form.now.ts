import { Form, default_view } from '@servicenow/sdk/core'

Form({
    table: 'x_snc_code_graph_h_run',
    view: default_view,
    sections: [
        {
            caption: 'Analysis Run',
            content: [
                {
                    layout: 'two-column',
                    leftElements: [
                        { field: 'request', type: 'table_field' },
                        { field: 'run_number', type: 'table_field' },
                        { field: 'status', type: 'table_field' },
                        { field: 'phase', type: 'table_field' },
                        { field: 'truncated_reason', type: 'table_field' },
                        { field: 'mode', type: 'table_field' },
                        { field: 'baseline_run', type: 'table_field' },
                        { field: 'progress', type: 'table_field' },
                        { field: 'rulebook_version', type: 'table_field' },
                    ],
                    rightElements: [
                        { field: 'started_at', type: 'table_field' },
                        { field: 'ended_at', type: 'table_field' },
                        { field: 'working_seconds', type: 'table_field' },
                        { field: 'node_count', type: 'table_field' },
                        { field: 'jump_count', type: 'table_field' },
                        { field: 'trigger_count', type: 'table_field' },
                        { field: 'announcement_cursor', type: 'table_field' },
                        { field: 'log_window_start', type: 'table_field' },
                        { field: 'log_window_end', type: 'table_field' },
                    ],
                },
                {
                    layout: 'one-column',
                    elements: [
                        { field: 'mode_switches', type: 'table_field' },
                        { field: 'pending_decision', type: 'table_field' },
                        { field: 'settings_snapshot', type: 'table_field' },
                        { field: 'crawl_state', type: 'table_field' },
                    ],
                },
            ],
        },
    ],
})
