import '@servicenow/sdk/global'
import { Test } from '@servicenow/sdk/core'
import { analystRole } from '../security/roles.now'

// Looked up on the instance:
// - script_include_admin role (needed to read Script Include artefacts, S1)
// - this app's scope (x_snc_code_graph_h)
// - Script Include CGHPSecurity (artefact of this app, used as analysis target)
const SCRIPT_INCLUDE_ADMIN_ROLE = 'af19ae3e0a0a0b580182fee3baf519a9'
const APP_SCOPE = '3ea29ff83b341b908d00512a85e45a8c'
const CGHP_SECURITY_SI = '090f49bb85f644339f07f5c716e98bb2'

Test(
    {
        $id: Now.ID['cghp_rulebook_quick_test'],
        name: 'CGHP Proto 1 - Rulebook quick test',
        description:
            'As a dedicated analyst (with script_include_admin to read the artefact), creates a draft request on SI CGHPSecurity and asserts: entry point with function "all" is blocked (R2), a named existing function is accepted, max_depth=20 is clamped to 6 (R7), moving analysis_status to running passes the start gate (snapshot stored, task state=Work in Progress) and blocked attempts are traced (R11).',
        failOnServerError: true,
    },
    (atf) => {
        atf.server.createUser({
            $id: Now.ID['cghp_qt_user'],
            firstName: 'CGHP',
            lastName: 'Analyst Test',
            roles: [analystRole, SCRIPT_INCLUDE_ADMIN_ROLE],
        })

        // 1. Draft request on a Script Include artefact
        const req = atf.server.recordInsert({
            $id: Now.ID['cghp_qt_insert_request'],
            table: 'x_snc_code_graph_h_request',
            fieldValues: {
                short_description: 'ATF quick test - CGHPSecurity',
                application: APP_SCOPE,
                artefact_type: 'script_include',
                artefact_table: 'sys_script_include',
                artefact: CGHP_SECURITY_SI,
            },
            assert: 'record_successfully_inserted',
        })

        atf.server.recordValidation({
            $id: Now.ID['cghp_qt_validate_draft'],
            table: 'x_snc_code_graph_h_request',
            recordId: req.record_id,
            fieldValues: 'analysis_status=draft^state=1^rulebook_version=1.0',
            assert: 'record_validated',
        })

        // 2. Negative R2: "all functions" must be refused
        atf.server.recordInsert({
            $id: Now.ID['cghp_qt_ep_all'],
            table: 'x_snc_code_graph_h_entry_point',
            fieldValues: {
                request: req.record_id,
                field_name: 'script',
                function_name: 'all',
                language: 'server',
                role: 'body',
            },
            assert: 'record_not_inserted',
        })

        // 3. Positive R2/R3: named, existing function is accepted
        atf.server.recordInsert({
            $id: Now.ID['cghp_qt_ep_named'],
            table: 'x_snc_code_graph_h_entry_point',
            fieldValues: {
                request: req.record_id,
                field_name: 'script',
                function_name: 'canSeeRequest',
                language: 'server',
                role: 'body',
            },
            assert: 'record_successfully_inserted',
        })

        // 4. R7: looser limit is clamped back to the ceiling (6)
        atf.server.recordUpdate({
            $id: Now.ID['cghp_qt_update_depth'],
            table: 'x_snc_code_graph_h_request',
            recordId: req.record_id,
            fieldValues: { max_depth: 20 },
            assert: 'record_successfully_updated',
        })

        atf.server.recordValidation({
            $id: Now.ID['cghp_qt_validate_depth'],
            table: 'x_snc_code_graph_h_request',
            recordId: req.record_id,
            fieldValues: 'max_depth=6',
            assert: 'record_validated',
        })

        // 5. Start gate: leaving Draft validates and snapshots
        atf.server.recordUpdate({
            $id: Now.ID['cghp_qt_start'],
            table: 'x_snc_code_graph_h_request',
            recordId: req.record_id,
            fieldValues: { analysis_status: 'running' },
            assert: 'record_successfully_updated',
        })

        atf.server.recordValidation({
            $id: Now.ID['cghp_qt_validate_started'],
            table: 'x_snc_code_graph_h_request',
            recordId: req.record_id,
            fieldValues: 'analysis_status=running^state=2^settings_snapshotISNOTEMPTY^blocked_attempts=2',
            assert: 'record_validated',
        })

        // 6. Trace: blocked attempts and settings snapshot interactions exist
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_qt_check_trace'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    // Request created by the "insert request" step (sys_id of that sys_atf_step record)
    var requestId = steps('285fd947e72c4a9cbbf6db3389139581').record_id;
    var req = new GlideRecord('x_snc_code_graph_h_request');
    if (!requestId || !req.get(requestId)) {
        stepResult.setOutputMessage('Request not found (record_id from insert step: ' + requestId + ')');
        return false;
    }

    function count(type) {
        var ga = new GlideAggregate('x_snc_code_graph_h_interaction');
        ga.addQuery('request', req.getUniqueValue());
        ga.addQuery('type', type);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) : 0;
    }
    var blocked = count('rule_violation_blocked');
    var snapshots = count('settings_snapshot');
    stepResult.setOutputMessage('rule_violation_blocked=' + blocked + ', settings_snapshot=' + snapshots);
    assertEqual({ name: 'blocked attempts traced', shouldbe: 2, value: blocked });
    assertEqual({ name: 'settings snapshot traced', shouldbe: 1, value: snapshots });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })
    }
)
