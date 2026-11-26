import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPSecurity = ScriptInclude({
    $id: Now.ID['CGHPSecurity'],
    name: 'CGHPSecurity',
    apiName: 'x_snc_code_graph_h.CGHPSecurity',
    script: Now.include('../../server/script-includes/CGHPSecurity.js'),
    description:
        'Team visibility and edit-rights checks for Code Graph Health Scan records (requests, runs, engine output, decisions). Used by ACL scripts.',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
