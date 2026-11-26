import { ScriptInclude } from '@servicenow/sdk/core'

ScriptInclude({
    $id: Now.ID['5062c0a13b7cd3d08d00512a85e45a49'],
    name: 'CGHPLogFixture',
    script: Now.include('./sys_script_include_5062c0a13b7cd3d08d00512a85e45a49.server.js'),
    apiName: 'x_snc_code_graph_h.CGHPLogFixture',
    clientCallable: false,
    mobileCallable: false,
    active: true,
})
