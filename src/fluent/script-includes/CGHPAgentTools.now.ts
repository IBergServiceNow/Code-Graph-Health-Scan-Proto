import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPAgentTools = ScriptInclude({
    $id: Now.ID['CGHPAgentTools'],
    name: 'CGHPAgentTools',
    apiName: 'x_snc_code_graph_h.CGHPAgentTools',
    script: Now.include('../../server/script-includes/CGHPAgentTools.js'),
    description:
        'Code Graph Health Scan agent tool layer: runs as the chatting user (GlideRecordSecure) and exposes envelope-returning tools to list applications/artefacts, create a request, pick entry points one at a time, review, tighten limits, start and cancel analysis. Rule enforcement and tracing delegate to CGHPRulebook / CGHPSettings.',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
