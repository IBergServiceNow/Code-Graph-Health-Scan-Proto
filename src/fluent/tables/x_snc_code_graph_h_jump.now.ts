import { Table, ReferenceColumn, IntegerColumn, ChoiceColumn, StringColumn } from '@servicenow/sdk/core'

export const x_snc_code_graph_h_jump = Table({
    name: 'x_snc_code_graph_h_jump',
    label: 'Jump',
    schema: {
        run: ReferenceColumn({
            label: 'Analysis Run',
            referenceTable: 'x_snc_code_graph_h_run',
            mandatory: true,
        }),
        sequence: IntegerColumn({ label: 'Sequence' }),
        kind: ChoiceColumn({
            label: 'Kind',
            dropdown: 'dropdown_with_none',
            choices: {
                internal: { label: 'Internal', sequence: 10 },
                cross: { label: 'Cross', sequence: 20 },
                boundary: { label: 'Boundary', sequence: 30 },
                unresolved: { label: 'Unresolved', sequence: 40 },
                revisit: { label: 'Revisit', sequence: 50 },
            },
        }),
        from_node: ReferenceColumn({ label: 'From Node', referenceTable: 'x_snc_code_graph_h_node' }),
        to_node: ReferenceColumn({ label: 'To Node', referenceTable: 'x_snc_code_graph_h_node' }),
        call_expression: StringColumn({ label: 'Call Expression', maxLength: 1000 }),
        line: IntegerColumn({ label: 'Line' }),
        link_type: ChoiceColumn({
            label: 'Link Type',
            dropdown: 'dropdown_with_none',
            choices: {
                direct: { label: 'Direct', sequence: 10 },
                include: { label: 'Include', sequence: 20 },
                ajax: { label: 'Ajax', sequence: 30 },
                event: { label: 'Event', sequence: 40 },
                flow: { label: 'Flow', sequence: 50 },
                rest: { label: 'REST', sequence: 60 },
            },
        }),
        reachability: ChoiceColumn({
            label: 'Reachability',
            dropdown: 'dropdown_with_none',
            choices: {
                definite: { label: 'Definite', sequence: 10 },
                conditional: { label: 'Conditional', sequence: 20 },
                user_asserted: { label: 'User Asserted', sequence: 30 },
            },
        }),
        condition_text: StringColumn({ label: 'Condition Text', maxLength: 1000 }),
        mode_at_jump: ChoiceColumn({
            label: 'Mode At Jump',
            dropdown: 'dropdown_with_none',
            choices: {
                narrated: { label: 'Narrated', sequence: 10 },
                step_through: { label: 'Step Through', sequence: 20 },
            },
        }),
        decision: ChoiceColumn({
            label: 'Decision',
            dropdown: 'dropdown_with_none',
            choices: {
                auto: { label: 'Auto', sequence: 10 },
                user_continue: { label: 'User Continue', sequence: 20 },
                user_skip: { label: 'User Skip', sequence: 30 },
                user_add: { label: 'User Add', sequence: 40 },
                user_asserted: { label: 'User Asserted', sequence: 50 },
            },
        }),
        status: ChoiceColumn({
            label: 'Status',
            dropdown: 'dropdown_with_none',
            choices: {
                analysed: { label: 'Analysed', sequence: 10 },
                skipped: { label: 'Skipped', sequence: 20 },
                pending_user: { label: 'Pending User', sequence: 30 },
            },
        }),
    },
})
