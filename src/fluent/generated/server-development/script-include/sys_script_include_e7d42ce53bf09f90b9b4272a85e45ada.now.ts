import { ScriptInclude } from '@servicenow/sdk/core'

ScriptInclude({
    $id: Now.ID['e7d42ce53bf09f90b9b4272a85e45ada'],
    name: 'CGHPGraphFixture',
    script: Now.include('./sys_script_include_e7d42ce53bf09f90b9b4272a85e45ada.server.js'),
    apiName: 'x_snc_code_graph_h.CGHPGraphFixture',
    clientCallable: false,
    mobileCallable: false,
    active: true,
})
