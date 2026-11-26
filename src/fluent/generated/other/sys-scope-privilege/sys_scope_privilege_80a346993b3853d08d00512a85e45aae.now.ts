import { CrossScopePrivilege } from '@servicenow/sdk/core'

CrossScopePrivilege({
    $id: Now.ID['80a346993b3853d08d00512a85e45aae'],
    operation: 'read',
    status: 'allowed',
    targetName: 'syslog_app_scope',
    targetScope: 'global',
    targetType: 'sys_db_object',
})
