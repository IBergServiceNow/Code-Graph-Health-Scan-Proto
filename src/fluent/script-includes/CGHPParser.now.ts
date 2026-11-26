import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPParser = ScriptInclude({
    $id: Now.ID['CGHPParser'],
    name: 'CGHPParser',
    apiName: 'x_snc_code_graph_h.CGHPParser',
    script: Now.include('../../server/script-includes/CGHPParser.js'),
    description:
        'Code Graph Health Scan heuristic parser (pure, no DB): builds an IR (functions, loops, Glide variables, DB operations, references, patterns) from a code view where comments and string contents are blanked (R10: code is data).',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
