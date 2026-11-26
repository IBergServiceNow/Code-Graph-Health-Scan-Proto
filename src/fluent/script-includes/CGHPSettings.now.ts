import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPSettings = ScriptInclude({
    $id: Now.ID['CGHPSettings'],
    name: 'CGHPSettings',
    apiName: 'x_snc_code_graph_h.CGHPSettings',
    script: Now.include('../../server/script-includes/CGHPSettings.js'),
    description:
        'Resolves effective Code Graph Health Scan settings from system properties (bounds, safe defaults, stop profiles, allowed modes) and applies stricter-only request limits (R7). Produces settings snapshots.',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
