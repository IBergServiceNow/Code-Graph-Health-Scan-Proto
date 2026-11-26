import '@servicenow/sdk/global'
import { Record } from '@servicenow/sdk/core'

// Skill metadata that makes the agentic workflow "Code Graph Health Scan Proto 1" discoverable in the
// Now Assist (ServiceNow Otto) panel. AI Agent Studio creates this record when the workflow is saved in its
// guided setup; the Fluent AiAgenticWorkflow API does not. It was created on the instance on 2026-11-25 and is
// adopted here with its existing sys_id so it ships with the app. Change it here, not in AI Agent Studio.
export const codeGraphWorkflowSkill = Record({
    $id: '72d663cd3b7c1b90b9b4272a85e45a3a',
    table: 'sn_aia_skill_metadata',
    data: {
        name: 'Code Graph Health Scan Proto 1',
        internal_name: 'global.x_snc_code_graph_h.Code Graph Health Scan Proto 1',
        description:
            'Guided, reachability-bounded performance analysis of ONE ServiceNow scripted artefact (Business Rule, Script Include, UI Action, Script Action or Client Script): pick the application, one artefact and named entry points, review, run Narrated or Step-through, and get findings, trigger points and what was not followed.',
        document_table: 'sn_aia_usecase',
        document_id: 'd8d6c76cf46c4e33bc99c64fd8f47937', // agentic workflow Code Graph Health Scan Proto 1
        sys_domain: 'global',
    },
})
