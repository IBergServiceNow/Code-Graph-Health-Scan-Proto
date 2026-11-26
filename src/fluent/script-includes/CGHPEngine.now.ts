import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPEngine = ScriptInclude({
    $id: Now.ID['CGHPEngine'],
    name: 'CGHPEngine',
    apiName: 'x_snc_code_graph_h.CGHPEngine',
    script: Now.include('../../server/script-includes/CGHPEngine.js'),
    description:
        'Code Graph Health Scan engine: reachability crawler from the request entry points (R4), budget hard stops (R7), trigger point detection with triggered Business Rules as metadata only (R5) and the local performance rules. Writes only x_snc_code_graph_h_* tables (R8).',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
