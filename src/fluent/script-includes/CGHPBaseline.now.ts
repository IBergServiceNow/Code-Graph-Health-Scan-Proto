import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPBaseline = ScriptInclude({
    $id: Now.ID['CGHPBaseline'],
    name: 'CGHPBaseline',
    apiName: 'x_snc_code_graph_h.CGHPBaseline',
    script: Now.include('../../server/script-includes/CGHPBaseline.js'),
    description:
        'Baseline comparison for Code Graph Health Scan: finds a comparable earlier run, sets the request baseline, diffs findings (new / resolved / changed / unchanged / not compared) and applies active team decisions to findings.',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
