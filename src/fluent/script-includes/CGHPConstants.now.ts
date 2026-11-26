import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPConstants = ScriptInclude({
    $id: Now.ID['CGHPConstants'],
    name: 'CGHPConstants',
    apiName: 'x_snc_code_graph_h.CGHPConstants',
    script: Now.include('../../server/script-includes/CGHPConstants.js'),
    description:
        'Code Graph Health Scan shared constants: app table names (TABLES), artefact type -> table map (ARTEFACT_TABLES) and the artefact types supported by the agent (SUPPORTED_AGENT_TYPES).',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
