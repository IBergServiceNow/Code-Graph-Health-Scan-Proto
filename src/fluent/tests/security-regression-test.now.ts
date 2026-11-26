import '@servicenow/sdk/global'
import { Test } from '@servicenow/sdk/core'
import { analystRole, viewerRole } from '../security/roles.now'

// Security batch regression (T1, T2, T8) run as impersonated non-admin users.
// Fixtures in global metadata tables are created with ATF recordInsert steps (as admin, before impersonation)
// because a scoped script may not create sys_script_include / sysevent_script_action records. ATF rolls back.
const SCRIPT_INCLUDE_ADMIN_ROLE = 'af19ae3e0a0a0b580182fee3baf519a9'

Test(
    {
        $id: Now.ID['cghp_security_regression_test'],
        name: 'CGHP Proto 1 - Security regression test',
        description:
            'As a non-admin analyst (analyst + script_include_admin, no script action role) and a viewer: a foreign-team request is not visible and its results cannot be read or driven (S2); engine-owned request fields cannot be edited and a tampered latest_run is refused (T1); a script action the analyst cannot read is recorded as no_access and never analysed (T2/S1); a viewer cannot create, start or drive analyses (T8).',
        failOnServerError: false,
    },
    (atf) => {
        // ---------- fixtures (admin) ----------
        atf.server.recordInsert({
            $id: Now.ID['cghp_sec_fx_si'],
            table: 'sys_script_include',
            fieldValues: {
                name: 'CGHPSecFixtureA',
                api_name: 'x_snc_code_graph_h.CGHPSecFixtureA',
                access: 'package_private',
                active: true,
                client_callable: false,
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
                script: `var CGHPSecFixtureA = Class.create();
CGHPSecFixtureA.prototype = {
  initialize: function() {},
  run: function() {
    gs.eventQueue('x_snc_code_graph_h.secfixture', null, '', '');
    var gr = new GlideRecord('x_snc_code_graph_h_app_team');
    gr.addQuery('active', true);
    gr.query();
    return gr.hasNext();
  },
  type: 'CGHPSecFixtureA'
};`,
            },
            assert: 'record_successfully_inserted',
        })
        atf.server.recordInsert({
            $id: Now.ID['cghp_sec_fx_event'],
            table: 'sysevent_register',
            fieldValues: {
                event_name: 'x_snc_code_graph_h.secfixture',
                description: 'CGHP security regression fixture event',
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
            },
            assert: 'record_successfully_inserted',
        })
        atf.server.recordInsert({
            $id: Now.ID['cghp_sec_fx_action'],
            table: 'sysevent_script_action',
            fieldValues: {
                name: 'CGHP Sec Fixture Action',
                event_name: 'x_snc_code_graph_h.secfixture',
                script: 'gs.info("CGHP sec fixture action");',
                active: true,
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
            },
            assert: 'record_successfully_inserted',
        })

        // Foreign-team request with a run and a finding (admin, plain GlideRecord on app tables)
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_sec_foreign_setup'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    /* Leftover guard: a fixture left behind by an earlier run (ATF rollback failure) would be resolved by name */
    var LEFTOVER_SI = ['CGHPSecFixtureA'];
    for (var lfi = 0; lfi < LEFTOVER_SI.length; lfi++) {
        var lfa = new GlideAggregate('sys_script_include');
        lfa.addQuery('name', LEFTOVER_SI[lfi]);
        lfa.addAggregate('COUNT');
        lfa.query();
        var lfn = lfa.next() ? parseInt(lfa.getAggregate('COUNT'), 10) || 0 : 0;
        if (lfn > 1) {
            stepResult.setOutputMessage('Leftover fixture found: ' + LEFTOVER_SI[lfi] + ' (' + lfn + ' copies). Delete the older copy and rerun.');
            return false;
        }
    }

    var req = new GlideRecord('x_snc_code_graph_h_request');
    req.initialize();
    req.setValue('short_description', 'CGHP foreign team request');
    req.setValue('application', '3ea29ff83b341b908d00512a85e45a8c');
    req.setValue('artefact_type', 'script_include');
    req.setValue('artefact_table', 'sys_script_include');
    req.setValue('artefact', '090f49bb85f644339f07f5c716e98bb2');
    var reqId = req.insert();
    if (!reqId) { stepResult.setOutputMessage('Foreign request insert failed'); return false; }
    var run = new GlideRecord('x_snc_code_graph_h_run');
    run.initialize();
    run.setValue('request', reqId);
    run.setValue('run_number', 1);
    run.setValue('status', 'complete');
    var runId = run.insert();
    var f = new GlideRecord('x_snc_code_graph_h_finding');
    f.initialize();
    f.setValue('run', runId);
    f.setValue('severity', 'high');
    f.setValue('problem', 'foreign finding');
    f.setValue('finding_key', 'foreign|x');
    f.insert();
    var r2 = new GlideRecord('x_snc_code_graph_h_request');
    r2.get(reqId);
    r2.setValue('latest_run', runId);
    r2.update();
    stepResult.setOutputMessage('foreign request ' + r2.getValue('number') + ' run ' + runId);
    return !!runId;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // ---------- analyst (non-admin) ----------
        atf.server.createUser({
            $id: Now.ID['cghp_sec_analyst'],
            firstName: 'CGHP',
            lastName: 'Security Analyst',
            roles: [analystRole, SCRIPT_INCLUDE_ADMIN_ROLE],
        })

        atf.server.runServerSideScript({
            $id: Now.ID['cghp_sec_analyst_checks'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    var got = {};
    if (gs.hasRole('admin')) { stepResult.setOutputMessage('runs as admin, not as the analyst'); return false; }
    var t = new x_snc_code_graph_h.CGHPAgentTools();

    // Fixture and foreign ids (plain reads, metadata lookup only)
    var fr = new GlideRecord('x_snc_code_graph_h_request');
    fr.addQuery('short_description', 'CGHP foreign team request');
    fr.orderByDesc('sys_created_on');
    fr.setLimit(1);
    fr.query();
    if (!fr.next()) { stepResult.setOutputMessage('foreign request not found'); return false; }
    var foreignId = fr.getUniqueValue();
    var foreignRun = fr.getValue('latest_run');
    var si = new GlideRecord('sys_script_include');
    si.addQuery('name', 'CGHPSecFixtureA');
    si.setLimit(1);
    si.query();
    if (!si.next()) { stepResult.setOutputMessage('fixture SI not found'); return false; }
    var siId = si.getUniqueValue();

    // a) S2: foreign request is not visible, results cannot be read or driven
    var sec = new GlideRecordSecure('x_snc_code_graph_h_request');
    got.foreign_visible = sec.get(foreignId);
    got.foreign_results_ok = t.getResults(foreignId).ok;
    got.foreign_decide_ok = t.decideJump(foreignId, 'continue').ok;

    // own request
    var start = t.startRequest(APP, 'script_include', siId, 'CGHP sec own');
    got.start_ok = start.ok;
    if (!start.ok) { stepResult.setOutputMessage('startRequest failed: ' + start.message); return false; }
    var ownId = start.data.request_sys_id || start.data.sys_id;
    got.ep_ok = t.setEntryPoint(ownId, 'script', 'run').ok;
    var sa = t.startAnalysis(ownId, 'narrated');
    got.analysis_ok = sa.ok;
    got.analysis_msg = sa.message;

    var own = new GlideRecord('x_snc_code_graph_h_request');
    own.get(ownId);
    var ownRun = own.getValue('latest_run');

    // b) T1: engine-owned field cannot be written through a secure update
    var s2 = new GlideRecordSecure('x_snc_code_graph_h_request');
    if (s2.get(ownId)) {
        s2.setValue('latest_run', foreignRun);
        s2.update();
    }
    own = new GlideRecord('x_snc_code_graph_h_request');
    own.get(ownId);
    got.latest_run_tampered_by_form = own.getValue('latest_run') === foreignRun;

    // simulated tampering (server side) is refused by the ownership check
    own.setValue('latest_run', foreignRun);
    own.update();
    var tampered = t.getResults(ownId);
    got.tampered_results_ok = tampered.ok;
    own = new GlideRecord('x_snc_code_graph_h_request');
    own.get(ownId);
    own.setValue('latest_run', ownRun);
    own.update();
    got.own_results_ok = t.getResults(ownId).ok;

    // c) T2/S1: unreadable script action is no_access, never analysed
    function count(q) {
        var ga = new GlideAggregate('x_snc_code_graph_h_node');
        ga.addEncodedQuery(q);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    }
    got.sa_analysed = count('run=' + ownRun + '^artefact_table=sysevent_script_action^node_type=analysed');
    got.sa_no_access = count('run=' + ownRun + '^artefact_table=sysevent_script_action^node_type=no_access');
    got.run_analysed = count('run=' + ownRun + '^node_type=analysed^function_name=run');

    // hand the own request to the viewer step
    outputs.table = 'x_snc_code_graph_h_request';
    outputs.record_id = ownId;
    stepResult.setOutputMessage(JSON.stringify(got));
    assertEqual({ name: 'S2 foreign request not visible', shouldbe: false, value: got.foreign_visible });
    assertEqual({ name: 'S2 foreign results refused', shouldbe: false, value: got.foreign_results_ok });
    assertEqual({ name: 'S2 foreign decide refused', shouldbe: false, value: got.foreign_decide_ok });
    assertEqual({ name: 'own entry point added', shouldbe: true, value: got.ep_ok });
    assertEqual({ name: 'own analysis ran', shouldbe: true, value: got.analysis_ok });
    assertEqual({ name: 'T1 latest_run not editable', shouldbe: false, value: got.latest_run_tampered_by_form });
    assertEqual({ name: 'T1 tampered latest_run refused', shouldbe: false, value: got.tampered_results_ok });
    assertEqual({ name: 'own results readable', shouldbe: true, value: got.own_results_ok });
    assertEqual({ name: 'entry function analysed', shouldbe: 1, value: got.run_analysed });
    assertEqual({ name: 'T2 script action not analysed', shouldbe: 0, value: got.sa_analysed });
    assertEqual({ name: 'T2 script action recorded no_access', shouldbe: 1, value: got.sa_no_access });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // ---------- viewer ----------
        atf.server.createUser({
            $id: Now.ID['cghp_sec_viewer'],
            firstName: 'CGHP',
            lastName: 'Security Viewer',
            roles: [viewerRole],
        })

        atf.server.runServerSideScript({
            $id: Now.ID['cghp_sec_viewer_checks'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    if (gs.hasRole('x_snc_code_graph_h.analyst')) { stepResult.setOutputMessage('viewer unexpectedly has analyst role'); return false; }
    var t = new x_snc_code_graph_h.CGHPAgentTools();
    // request created by the analyst step (its sys_atf_step sys_id)
    var ownId = steps('8c417d116552419ca27e016403e1ec4f').record_id;
    if (!ownId) { stepResult.setOutputMessage('own request id not passed from the analyst step'); return false; }
    var own = { getUniqueValue: function() { return ownId; } };
    var si = new GlideRecord('sys_script_include');
    si.addQuery('name', 'CGHPSecFixtureA');
    si.setLimit(1);
    si.query();
    var got = {
        start_request_ok: t.startRequest(APP, 'script_include', si.next() ? si.getUniqueValue() : '', 'CGHP viewer attempt').ok,
        start_analysis_ok: t.startAnalysis(own.getUniqueValue(), 'narrated').ok,
        decide_ok: t.decideJump(own.getUniqueValue(), 'continue').ok,
        cancel_ok: t.cancelRequest(own.getUniqueValue(), 'viewer attempt').ok
    };
    stepResult.setOutputMessage(JSON.stringify(got));
    assertEqual({ name: 'T8 viewer cannot create requests', shouldbe: false, value: got.start_request_ok });
    assertEqual({ name: 'T8 viewer cannot start analysis', shouldbe: false, value: got.start_analysis_ok });
    assertEqual({ name: 'T8 viewer cannot decide jumps', shouldbe: false, value: got.decide_ok });
    assertEqual({ name: 'T8 viewer cannot cancel', shouldbe: false, value: got.cancel_ok });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })
    }
)
