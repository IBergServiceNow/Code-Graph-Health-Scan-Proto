import '@servicenow/sdk/global'
import { CrossScopePrivilege } from '@servicenow/sdk/core'

// Execute the admin-created Global bridge global.CGHPTxnMetrics (syslog_transaction aggregates).
// The bridge itself is not shipped with this app.
CrossScopePrivilege({
    $id: Now.ID['cghp_xsp_txn_bridge_execute'],
    operation: 'execute',
    status: 'allowed',
    targetName: 'CGHPTxnMetrics',
    targetScope: 'global',
    targetType: 'sys_script_include',
})
