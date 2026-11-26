import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPRulebook = ScriptInclude({
    $id: Now.ID['CGHPRulebook'],
    name: 'CGHPRulebook',
    apiName: 'x_snc_code_graph_h.CGHPRulebook',
    script: Now.include('../../server/script-includes/CGHPRulebook.js'),
    description:
        'Code Graph Health Scan rulebook enforcement: artefact (R1), named functions (R2), explicit entry points (R3), stricter-only limits (R7), rate/run limits, rule messages and interaction tracing of blocked attempts (R11).',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
