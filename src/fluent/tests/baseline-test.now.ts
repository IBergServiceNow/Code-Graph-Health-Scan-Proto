import '@servicenow/sdk/global'
import { Test } from '@servicenow/sdk/core'
import { analystRole } from '../security/roles.now'

// Part D: baseline comparison (CGHPBaseline via CGHPAgentTools getPriorAnalyses / setBaseline / getResults).
// Fixtures in global tables (sys_script_include, sys_user_group) are created with ATF recordInsert steps as the
// ATF runner (admin) before impersonation; scoped scripts cannot insert or update sys_script_include, so the
// fixture is changed to version 2 with a recordUpdate step. ATF rolls everything back.
// script_include_admin role (needed to read Script Include artefacts, S1)
const SCRIPT_INCLUDE_ADMIN_ROLE = 'af19ae3e0a0a0b580182fee3baf519a9'

const FIXTURE_V1 = `var CGHPBaseFixture = Class.create();
CGHPBaseFixture.prototype = {
  initialize: function() {},
  scan: function() {
    var a = new GlideRecord('x_snc_code_graph_h_app_team');
    a.addQuery('active', true);
    a.setLimit(10);
    a.query();
    while (a.next()) {
      var r = new GlideRecord('x_snc_code_graph_h_rule');
      r.get(a.getValue('team'));
    }
    var c = new GlideRecord('x_snc_code_graph_h_rule');
    c.query();
    return c.getRowCount();
  },
  type: 'CGHPBaseFixture'
};`

const FIXTURE_V2 = `var CGHPBaseFixture = Class.create();
CGHPBaseFixture.prototype = {
  initialize: function() {},
  scan: function() {
    var a = new GlideRecord('x_snc_code_graph_h_app_team');
    a.addQuery('active', true);
    a.setLimit(10);
    a.query();
    while (a.next()) {
      var r = new GlideRecord('x_snc_code_graph_h_rule');
      r.get(a.getValue('team'));
    }
    var g = new GlideAggregate('x_snc_code_graph_h_rule');
    g.addAggregate('COUNT');
    g.query();
    return g.next() ? parseInt(g.getAggregate('COUNT'), 10) : 0;
  },
  type: 'CGHPBaseFixture'
};`

Test(
    {
        $id: Now.ID['cghp_baseline_test'],
        name: 'CGHP Proto 1 - Baseline test',
        description:
            'As an impersonated analyst (analyst + script_include_admin, not admin): run 1 analyses CGHPBaseFixture.scan (v1: query in loop + getRowCount) with no earlier comparable analysis (getPriorAnalyses found=false) and asserts PERF-QUERY-IN-LOOP and PERF-ROWCOUNT; the fixture is then updated to v2 (GlideAggregate COUNT instead of getRowCount, loop unchanged). Run 2 on the same entry point gets run 1 offered by getPriorAnalyses, a foreign-team run (admin-created request of another group) is refused as baseline, run 1 is accepted, and after the narrated run getResults shows comparison.compared=true with PERF-ROWCOUNT resolved and PERF-QUERY-IN-LOOP changed/unchanged, request.baseline_run = run 1, a reuse_offer interaction, and a baseline change after start is refused.',
        failOnServerError: false,
    },
    (atf) => {
        // ---------- fixtures (ATF runner / admin, before impersonation) ----------
        const si = atf.server.recordInsert({
            $id: Now.ID['cghp_bl_fx_si'],
            table: 'sys_script_include',
            fieldValues: {
                name: 'CGHPBaseFixture',
                api_name: 'x_snc_code_graph_h.CGHPBaseFixture',
                access: 'package_private',
                active: true,
                client_callable: false,
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
                script: FIXTURE_V1,
            },
            assert: 'record_successfully_inserted',
        })

        // Foreign team (the analyst is not a member)
        atf.server.recordInsert({
            $id: Now.ID['cghp_bl_fx_group'],
            table: 'sys_user_group',
            fieldValues: {
                name: 'CGHP Baseline Test Team',
                description: 'CGHP baseline test foreign team fixture',
            },
            assert: 'record_successfully_inserted',
        })

        // Foreign-team request on the same fixture artefact with a complete run (admin, plain GlideRecord on app tables)
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_bl_foreign_setup'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    /* Leftover guard: a fixture left behind by an earlier run (ATF rollback failure) would be resolved by name */
    var LEFTOVER = [['sys_script_include', 'CGHPBaseFixture'], ['sys_user_group', 'CGHP Baseline Test Team']];
    for (var lfi = 0; lfi < LEFTOVER.length; lfi++) {
        var lfa = new GlideAggregate(LEFTOVER[lfi][0]);
        lfa.addQuery('name', LEFTOVER[lfi][1]);
        lfa.addAggregate('COUNT');
        lfa.query();
        var lfn = lfa.next() ? parseInt(lfa.getAggregate('COUNT'), 10) || 0 : 0;
        if (lfn > 1) {
            stepResult.setOutputMessage('Leftover fixture found: ' + LEFTOVER[lfi][1] + ' (' + lfn + ' copies). Delete the older copy and rerun.');
            return false;
        }
    }

    var si = new GlideRecord('sys_script_include');
    si.addQuery('name', 'CGHPBaseFixture');
    si.orderByDesc('sys_created_on');
    si.setLimit(1);
    si.query();
    if (!si.next()) { stepResult.setOutputMessage('fixture CGHPBaseFixture not found'); return false; }
    var grp = new GlideRecord('sys_user_group');
    grp.addQuery('name', 'CGHP Baseline Test Team');
    grp.orderByDesc('sys_created_on');
    grp.setLimit(1);
    grp.query();
    if (!grp.next()) { stepResult.setOutputMessage('group CGHP Baseline Test Team not found'); return false; }

    var req = new GlideRecord('x_snc_code_graph_h_request');
    req.initialize();
    req.setValue('short_description', 'CGHP base foreign request');
    req.setValue('application', '3ea29ff83b341b908d00512a85e45a8c');
    req.setValue('artefact_type', 'script_include');
    req.setValue('artefact_table', 'sys_script_include');
    req.setValue('artefact', si.getUniqueValue());
    req.setValue('assignment_group', grp.getUniqueValue());
    var reqId = req.insert();
    if (!reqId) { stepResult.setOutputMessage('foreign request insert failed'); return false; }
    var run = new GlideRecord('x_snc_code_graph_h_run');
    run.initialize();
    run.setValue('request', reqId);
    run.setValue('run_number', 1);
    run.setValue('status', 'complete');
    run.setValue('ended_at', new GlideDateTime());
    var runId = run.insert();
    if (!runId) { stepResult.setOutputMessage('foreign run insert failed'); return false; }
    var r2 = new GlideRecord('x_snc_code_graph_h_request');
    r2.get(reqId);
    r2.setValue('latest_run', runId);
    r2.update();
    stepResult.setOutputMessage(JSON.stringify({ foreign_request: r2.getValue('number'), foreign_run: String(runId), group: grp.getUniqueValue() }));
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // ---------- analyst (non-admin) ----------
        atf.server.createUser({
            $id: Now.ID['cghp_bl_analyst'],
            firstName: 'CGHP',
            lastName: 'Baseline Analyst',
            roles: [analystRole, SCRIPT_INCLUDE_ADMIN_ROLE],
        })

        // Run 1 on fixture v1
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_bl_run1'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    /* Leftover guard: a fixture left behind by an earlier run (ATF rollback failure) would be resolved by name */
    var LEFTOVER_SI = ['CGHPBaseFixture'];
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

    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    var got = {};
    function out(m) { stepResult.setOutputMessage((m ? 'FAILED: ' + m + ' | ' : '') + JSON.stringify(got)); }
    if (gs.hasRole('admin')) { out('step runs as admin, not as the analyst'); return false; }
    if (!gs.hasRole('x_snc_code_graph_h.analyst')) { out('test user lacks analyst role'); return false; }
    var tools = new x_snc_code_graph_h.CGHPAgentTools();

    var fx = new GlideRecord('sys_script_include');
    fx.addQuery('name', 'CGHPBaseFixture');
    fx.orderByDesc('sys_created_on');
    fx.setLimit(1);
    fx.query();
    if (!fx.next()) { out('fixture CGHPBaseFixture not found'); return false; }
    var siId = fx.getUniqueValue();

    var start = tools.startRequest(APP, 'script_include', siId, 'CGHP base run 1');
    got.start_ok = start.ok;
    if (!start.ok) { out('startRequest: ' + start.message); return false; }
    var reqId = start.data.request_sys_id;
    var ep = tools.setEntryPoint(reqId, 'script', 'scan');
    got.ep_ok = ep.ok;
    if (!ep.ok) { out('setEntryPoint: ' + ep.message); return false; }
    var prior = tools.getPriorAnalyses(reqId);
    got.prior_ok = prior.ok;
    got.prior_found = !!(prior.data && prior.data.found);
    var sa = tools.startAnalysis(reqId, 'narrated');
    got.analysis_ok = sa.ok;
    got.analysis_msg = sa.message;
    if (!sa.ok) { out('startAnalysis: ' + sa.message); return false; }

    var req = new GlideRecord('x_snc_code_graph_h_request');
    req.get(reqId);
    got.status = req.getValue('analysis_status');
    var runId = String(req.getValue('latest_run') || '');
    got.run = runId;
    var rules = {};
    var f = new GlideRecord('x_snc_code_graph_h_finding');
    f.addQuery('run', runId);
    f.query();
    while (f.next()) { if (!f.rule.nil()) rules[String(f.rule.rule_id)] = true; }
    got.rules = [];
    for (var k in rules) { if (rules.hasOwnProperty(k)) got.rules.push(k); }

    /* hand the run-1 request to the run-2 step */
    outputs.table = 'x_snc_code_graph_h_request';
    outputs.record_id = reqId;

    out('');
    assertEqual({ name: 'run 1 entry point added', shouldbe: true, value: got.ep_ok });
    assertEqual({ name: 'run 1 getPriorAnalyses ok', shouldbe: true, value: got.prior_ok });
    assertEqual({ name: 'run 1 no earlier comparable analysis', shouldbe: false, value: got.prior_found });
    assertEqual({ name: 'run 1 analysis started', shouldbe: true, value: got.analysis_ok });
    assertEqual({ name: 'run 1 completed', shouldbe: 'completed', value: got.status });
    assertEqual({ name: 'run 1 PERF-QUERY-IN-LOOP', shouldbe: true, value: rules.hasOwnProperty('PERF-QUERY-IN-LOOP') });
    assertEqual({ name: 'run 1 PERF-ROWCOUNT', shouldbe: true, value: rules.hasOwnProperty('PERF-ROWCOUNT') });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // Fixture v2: getRowCount replaced by GlideAggregate COUNT, loop unchanged.
        // Fixture maintenance only (not the behaviour under test), hence enforceSecurity false.
        atf.server.recordUpdate({
            $id: Now.ID['cghp_bl_fx_si_v2'],
            table: 'sys_script_include',
            recordId: si.record_id,
            fieldValues: {
                script: FIXTURE_V2,
            },
            enforceSecurity: false,
            assert: 'record_successfully_updated',
        })

        // Run 2 on fixture v2 with run 1 as baseline
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_bl_run2'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    var got = {};
    function out(m) { stepResult.setOutputMessage((m ? 'FAILED: ' + m + ' | ' : '') + JSON.stringify(got)); }
    if (gs.hasRole('admin')) { out('step runs as admin, not as the analyst'); return false; }
    var tools = new x_snc_code_graph_h.CGHPAgentTools();
    var me = gs.getUserID();

    var fx = new GlideRecord('sys_script_include');
    fx.addQuery('name', 'CGHPBaseFixture');
    fx.orderByDesc('sys_created_on');
    fx.setLimit(1);
    fx.query();
    if (!fx.next()) { out('fixture CGHPBaseFixture not found'); return false; }
    var siId = fx.getUniqueValue();
    got.fixture_v2 = String(fx.getValue('script') || '').indexOf('getRowCount') === -1;

    /* run 1 and the foreign run (plain reads by unique short_description) */
    /* run-1 request passed from the run-1 step (sys_atf_step f96663116de24470b91da144388f3b4d) */
    var r1Id = steps('f96663116de24470b91da144388f3b4d').record_id;
    var r1 = new GlideRecord('x_snc_code_graph_h_request');
    if (!r1Id || !r1.get(r1Id)) { out('request of run 1 not found (id from run-1 step: ' + r1Id + ')'); return false; }
    var run1 = String(r1.getValue('latest_run') || '');
    var fr = new GlideRecord('x_snc_code_graph_h_request');
    fr.addQuery('short_description', 'CGHP base foreign request');
    fr.orderByDesc('sys_created_on');
    fr.setLimit(1);
    fr.query();
    if (!fr.next()) { out('foreign request not found'); return false; }
    var foreignRun = String(fr.getValue('latest_run') || '');

    var start = tools.startRequest(APP, 'script_include', siId, 'CGHP base run 2');
    got.start_ok = start.ok;
    if (!start.ok) { out('startRequest: ' + start.message); return false; }
    var reqId = start.data.request_sys_id;
    got.ep_ok = tools.setEntryPoint(reqId, 'script', 'scan').ok;

    var p = tools.getPriorAnalyses(reqId);
    got.prior_ok = p.ok;
    got.prior_found = !!(p.data && p.data.found);
    got.prior_is_run1 = !!(p.data && p.data.run_sys_id === run1);

    var fb = tools.setBaseline(reqId, foreignRun);
    got.foreign_ok = fb.ok;
    got.foreign_msg = fb.message;

    var sb = tools.setBaseline(reqId, p.data && p.data.run_sys_id ? p.data.run_sys_id : run1);
    got.set_ok = sb.ok;
    got.set_msg = sb.message;

    var sa = tools.startAnalysis(reqId, 'narrated');
    got.analysis_ok = sa.ok;
    if (!sa.ok) { out('startAnalysis: ' + sa.message); return false; }

    var late = tools.setBaseline(reqId, 'abcdef0123456789abcdef0123456789');
    got.late_ok = late.ok;

    var req2 = new GlideRecord('x_snc_code_graph_h_request');
    req2.get(reqId);
    got.status = req2.getValue('analysis_status');
    got.baseline_is_run1 = String(req2.getValue('baseline_run') || '') === run1;
    var run2 = String(req2.getValue('latest_run') || '');

    var res = tools.getResults(reqId);
    got.results_ok = res.ok;
    var cmp = (res.data && res.data.comparison) || {};
    got.compared = cmp.compared === true;
    got.counts = cmp.counts || {};
    got.rowcount_resolved = false;
    var removed = cmp.removed || [];
    for (var i = 0; i < removed.length; i++) {
        if (removed[i].rule_id === 'PERF-ROWCOUNT' && removed[i].status === 'resolved') got.rowcount_resolved = true;
    }
    got.qil_diff = 'missing';
    got.rowcount_in_run2 = false;
    var top = (res.data && res.data.top_findings) || [];
    for (var j = 0; j < top.length; j++) {
        if (top[j].rule_id === 'PERF-QUERY-IN-LOOP' && got.qil_diff === 'missing') got.qil_diff = top[j].diff_status;
        if (top[j].rule_id === 'PERF-ROWCOUNT') got.rowcount_in_run2 = true;
    }

    var ia = new GlideAggregate('x_snc_code_graph_h_interaction');
    ia.addQuery('request', reqId);
    ia.addQuery('type', 'reuse_offer');
    ia.addAggregate('COUNT');
    ia.query();
    got.reuse_offers = ia.next() ? parseInt(ia.getAggregate('COUNT'), 10) || 0 : 0;
    got.run2 = run2;

    out('');
    assertEqual({ name: 'fixture updated to v2', shouldbe: true, value: got.fixture_v2 });
    assertEqual({ name: 'run 2 entry point added', shouldbe: true, value: got.ep_ok });
    assertEqual({ name: 'run 2 getPriorAnalyses ok', shouldbe: true, value: got.prior_ok });
    assertEqual({ name: 'run 2 earlier analysis found', shouldbe: true, value: got.prior_found });
    assertEqual({ name: 'run 2 candidate is run 1', shouldbe: true, value: got.prior_is_run1 });
    assertEqual({ name: 'foreign-team run refused as baseline', shouldbe: false, value: got.foreign_ok });
    assertEqual({ name: 'foreign refusal names another team', shouldbe: true, value: String(got.foreign_msg).indexOf('another team') !== -1 });
    assertEqual({ name: 'run 1 accepted as baseline', shouldbe: true, value: got.set_ok });
    assertEqual({ name: 'run 2 analysis started', shouldbe: true, value: got.analysis_ok });
    assertEqual({ name: 'run 2 completed', shouldbe: 'completed', value: got.status });
    assertEqual({ name: 'baseline change after start refused', shouldbe: false, value: got.late_ok });
    assertEqual({ name: 'request 2 baseline_run is run 1', shouldbe: true, value: got.baseline_is_run1 });
    assertEqual({ name: 'getResults ok', shouldbe: true, value: got.results_ok });
    assertEqual({ name: 'comparison compared', shouldbe: true, value: got.compared });
    assertEqual({ name: 'at least one resolved', shouldbe: true, value: (parseInt(got.counts.resolved, 10) || 0) >= 1 });
    assertEqual({ name: 'PERF-ROWCOUNT resolved', shouldbe: true, value: got.rowcount_resolved });
    assertEqual({ name: 'PERF-ROWCOUNT gone in run 2', shouldbe: false, value: got.rowcount_in_run2 });
    assertEqual({ name: 'PERF-QUERY-IN-LOOP changed or unchanged', shouldbe: true, value: got.qil_diff === 'changed' || got.qil_diff === 'unchanged' });
    assertEqual({ name: 'reuse_offer interaction traced', shouldbe: true, value: got.reuse_offers >= 1 });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })
    }
)
