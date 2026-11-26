import '@servicenow/sdk/global'
import { AiAgenticWorkflow } from '@servicenow/sdk/core'

// Agentic workflow wrapper: makes the Code Graph Health Scan agent discoverable for non-admin users in the
// Now Assist (Otto) panel. The workflow only delegates; all rules stay in the agent and the tool layer.
export const codeGraphWorkflow = AiAgenticWorkflow({
    $id: Now.ID['cghp_code_graph_workflow'],
    name: 'Code Graph Health Scan Proto 1',
    description:
        'Guided, reachability-bounded performance analysis of ONE ServiceNow scripted artefact (Business Rule, Script Include, UI Action, Script Action or Client Script): pick the application, one artefact and named entry points, review, run Narrated or Step-through, and get findings, trigger points and what was not followed.',
    recordType: 'custom',
    executionMode: 'copilot',

    securityAcl: {
        $id: Now.ID['cghp_code_graph_workflow_acl'],
        type: 'Specific role',
        roles: [
            'f944416dd28745719ffd47e57bad0ec1', // x_snc_code_graph_h.viewer
            '79eb13c4c0e04d44aed1403bf4dfdcf2', // x_snc_code_graph_h.analyst
            '5d4f77d19cc7448286fcc4750f1df74c', // x_snc_code_graph_h.lead
            '8d5bf0cfddf6489c82746f5c95ae0bdd', // x_snc_code_graph_h.admin
        ],
    },

    // Dynamic user: same role ceiling as the agent
    dataAccess: {
        roleMap: [
            'x_snc_code_graph_h.viewer',
            'x_snc_code_graph_h.analyst',
            'x_snc_code_graph_h.lead',
            'script_include_admin',
            'business_rule_admin',
            'client_script_admin',
            'sysevent_script_action_admin',
            'ui_action_admin',
        ],
        description: 'Runs as the invoking user, limited to the Code Graph Health Scan and artefact read roles.',
    },

    team: {
        $id: Now.ID['cghp_code_graph_team'],
        name: 'Code Graph Health Scan Proto 1 Team',
        members: ['bd8cd9b6383e47e689fbdc92c2ae9ffc'], // Code Graph Health Scan Proto 1 Agent
    },

    versions: [
        {
            name: 'V1',
            number: 1,
            state: 'published',
            instructions:
                'Hand the whole conversation to the Code Graph Health Scan Proto 1 Agent and let it guide the user step by step, following its own rulebook and instructions. Do not analyse code, call tools or answer from other sources yourself.',
        },
    ],
})
