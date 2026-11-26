import '@servicenow/sdk/global'
import { Test } from '@servicenow/sdk/core'
import { analystRole, leadRole } from '../security/roles.now'

// Part D: team decisions on findings (CGHPAgentTools.decideFinding + CGHPBaseline.applyDecisions).
// The team group is created with a recordInsert step (sys_user_group is a global table) before impersonation and
// both test users join it through recordInsert steps on sys_user_grmember (as admin, before impersonation), so the
// lead positive case runs as a real non-admin lead of the owning team. ATF rolls everything back.
// script_include_admin role (needed to read Script Include artefacts, S1)
const SCRIPT_INCLUDE_ADMIN_ROLE = 'af19ae3e0a0a0b580182fee3baf519a9'

Test(
    {
        $id: Now.ID['cghp_decision_test'],
        name: 'CGHP Proto 1 - Decision test',
        description:
            'With the group CGHP Decision Test Team as request assignment_group: an impersonated analyst (team member, not lead) analyses CGHPDecFixture.scan (PERF-QUERY-IN-LOOP) and decideFinding ignored is refused (not a lead). An impersonated lead of the team is refused without a reason and for a two-id list, then ignores the finding with a reason: an active decision (team, ignored) is stored, the finding links to it and a finding_decision interaction is traced. A second request by the lead on the same entry point and team gets the decision applied automatically, and getResults lists the finding with decision ignored after the non-ignored findings.',
        failOnServerError: false,
    },
    (atf) => {
        // ---------- fixtures (ATF runner / admin, before impersonation) ----------
        atf.server.recordInsert({
            $id: Now.ID['cghp_dec_fx_si'],
            table: 'sys_script_include',
            fieldValues: {
                name: 'CGHPDecFixture',
                api_name: 'x_snc_code_graph_h.CGHPDecFixture',
                access: 'package_private',
                active: true,
                client_callable: false,
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
                script: `var CGHPDecFixture = Class.create();
CGHPDecFixture.prototype = {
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
    return true;
  },
  type: 'CGHPDecFixture'
};`,
            },
            assert: 'record_successfully_inserted',
        })

        const team = atf.server.recordInsert({
            $id: Now.ID['cghp_dec_fx_group'],
            table: 'sys_user_group',
            fieldValues: {
                name: 'CGHP Decision Test Team',
                description: 'CGHP decision test team fixture',
            },
            assert: 'record_successfully_inserted',
        })

        // ---------- test users + team memberships (as ATF runner / admin, before impersonation) ----------
        // createUser's groups input only takes static group sys_ids / Record<'sys_user_group'>; a step output
        // (team.record_id) there makes the build silently drop the whole Test, so memberships are inserted here.
        const analyst = atf.server.createUser({
            $id: Now.ID['cghp_dec_analyst'],
            firstName: 'CGHP',
            lastName: 'Decision Analyst',
            roles: [analystRole, SCRIPT_INCLUDE_ADMIN_ROLE],
            impersonate: false,
        })

        atf.server.recordInsert({
            $id: Now.ID['cghp_dec_analyst_member'],
            table: 'sys_user_grmember',
            fieldValues: {
                user: analyst.user,
                group: team.record_id,
            },
            assert: 'record_successfully_inserted',
        })

        const lead = atf.server.createUser({
            $id: Now.ID['cghp_dec_lead'],
            firstName: 'CGHP',
            lastName: 'Decision Lead',
            roles: [leadRole, SCRIPT_INCLUDE_ADMIN_ROLE],
            impersonate: false,
        })

        atf.server.recordInsert({
            $id: Now.ID['cghp_dec_lead_member'],
            table: 'sys_user_grmember',
            fieldValues: {
                user: lead.user,
                group: team.record_id,
            },
            assert: 'record_successfully_inserted',
        })

        // ---------- analyst (team member, not lead) ----------
        atf.server.impersonate({
            $id: Now.ID['cghp_dec_analyst_imp'],
            user: analyst.user,
        })

        atf.server.runServerSideScript({
            $id: Now.ID['cghp_dec_analyst_run'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    /* Leftover guard: a fixture left behind by an earlier run (ATF rollback failure) would be resolved by name */
    var LEFTOVER = [['sys_script_include', 'CGHPDecFixture'], ['sys_user_group', 'CGHP Decision Test Team']];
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

    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    var got = {};
    function out(m) { stepResult.setOutputMessage((m ? 'FAILED: ' + m + ' | ' : '') + JSON.stringify(got)); }
    if (gs.hasRole('admin')) { out('step runs as admin, not as the analyst'); return false; }
    if (gs.hasRole('x_snc_code_graph_h.lead')) { out('analyst unexpectedly has the lead role'); return false; }
    var tools = new x_snc_code_graph_h.CGHPAgentTools();

    var fx = new GlideRecord('sys_script_include');
    fx.addQuery('name', 'CGHPDecFixture');
    fx.orderByDesc('sys_created_on');
    fx.setLimit(1);
    fx.query();
    if (!fx.next()) { out('fixture CGHPDecFixture not found'); return false; }
    var siId = fx.getUniqueValue();
    var grp = new GlideRecord('sys_user_group');
    grp.addQuery('name', 'CGHP Decision Test Team');
    grp.orderByDesc('sys_created_on');
    grp.setLimit(1);
    grp.query();
    if (!grp.next()) { out('group CGHP Decision Test Team not found'); return false; }
    var teamId = grp.getUniqueValue();
    got.member = gs.getUser().isMemberOf(teamId);

    var start = tools.startRequest(APP, 'script_include', siId, 'CGHP dec run 1');
    got.start_ok = start.ok;
    if (!start.ok) { out('startRequest: ' + start.message); return false; }
    var reqId = start.data.request_sys_id;

    /* assignment_group is not engine-owned: the tools cannot set it, so set it with a plain update (draft request) */
    var rq = new GlideRecord('x_snc_code_graph_h_request');
    rq.get(reqId);
    rq.setValue('assignment_group', teamId);
    rq.update();
    rq = new GlideRecord('x_snc_code_graph_h_request');
    rq.get(reqId);
    got.group_set = rq.getValue('assignment_group') === teamId;

    got.ep_ok = tools.setEntryPoint(reqId, 'script', 'scan').ok;
    var sa = tools.startAnalysis(reqId, 'narrated');
    got.analysis_ok = sa.ok;
    if (!sa.ok) { out('startAnalysis: ' + sa.message); return false; }
    rq = new GlideRecord('x_snc_code_graph_h_request');
    rq.get(reqId);
    got.status = rq.getValue('analysis_status');
    var runId = String(rq.getValue('latest_run') || '');

    var f = new GlideRecord('x_snc_code_graph_h_finding');
    f.addQuery('run', runId);
    f.addQuery('rule.rule_id', 'PERF-QUERY-IN-LOOP');
    f.setLimit(1);
    f.query();
    var fid = f.next() ? f.getUniqueValue() : '';
    got.finding = !!fid;
    if (!fid) { out('no PERF-QUERY-IN-LOOP finding'); return false; }

    var d = tools.decideFinding(reqId, fid, 'ignored', 'x');
    got.decide_ok = d.ok;
    got.decide_msg = d.message;
    var dc = new GlideAggregate('x_snc_code_graph_h_decision');
    dc.addQuery('team', teamId);
    dc.addAggregate('COUNT');
    dc.query();
    got.decisions_after = dc.next() ? parseInt(dc.getAggregate('COUNT'), 10) || 0 : 0;

    /* hand the run-1 request to the lead step */
    outputs.table = 'x_snc_code_graph_h_request';
    outputs.record_id = reqId;

    out('');
    assertEqual({ name: 'analyst is a team member', shouldbe: true, value: got.member });
    assertEqual({ name: 'assignment_group set to the team', shouldbe: true, value: got.group_set });
    assertEqual({ name: 'entry point added', shouldbe: true, value: got.ep_ok });
    assertEqual({ name: 'analysis completed', shouldbe: 'completed', value: got.status });
    assertEqual({ name: 'PERF-QUERY-IN-LOOP found', shouldbe: true, value: got.finding });
    assertEqual({ name: 'analyst decision refused (not a lead)', shouldbe: false, value: got.decide_ok });
    assertEqual({ name: 'refusal names the lead rule', shouldbe: true, value: String(got.decide_msg).indexOf('lead') !== -1 });
    assertEqual({ name: 'no decision stored by the analyst', shouldbe: 0, value: got.decisions_after });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // ---------- lead of the team ----------
        atf.server.impersonate({
            $id: Now.ID['cghp_dec_lead_imp'],
            user: lead.user,
        })

        atf.server.runServerSideScript({
            $id: Now.ID['cghp_dec_lead_checks'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    var got = {};
    function out(m) { stepResult.setOutputMessage((m ? 'FAILED: ' + m + ' | ' : '') + JSON.stringify(got)); }
    if (gs.hasRole('admin')) { out('step runs as admin, not as the lead'); return false; }
    if (!gs.hasRole('x_snc_code_graph_h.lead')) { out('test user lacks the lead role'); return false; }
    var tools = new x_snc_code_graph_h.CGHPAgentTools();

    var grp = new GlideRecord('sys_user_group');
    grp.addQuery('name', 'CGHP Decision Test Team');
    grp.orderByDesc('sys_created_on');
    grp.setLimit(1);
    grp.query();
    if (!grp.next()) { out('group CGHP Decision Test Team not found'); return false; }
    var teamId = grp.getUniqueValue();
    got.member = gs.getUser().isMemberOf(teamId);
    var fx = new GlideRecord('sys_script_include');
    fx.addQuery('name', 'CGHPDecFixture');
    fx.orderByDesc('sys_created_on');
    fx.setLimit(1);
    fx.query();
    if (!fx.next()) { out('fixture CGHPDecFixture not found'); return false; }
    var siId = fx.getUniqueValue();

    /* request of the analyst step, passed via its output (sys_atf_step 8427490066604cedba95f6aa67c86156) */
    var rqId = steps('8427490066604cedba95f6aa67c86156').record_id;
    var rq = new GlideRecord('x_snc_code_graph_h_request');
    if (!rqId || !rq.get(rqId)) { out('request CGHP dec run 1 not found (id from analyst step: ' + rqId + ')'); return false; }
    var reqId = rq.getUniqueValue();
    var runId = String(rq.getValue('latest_run') || '');
    var f = new GlideRecord('x_snc_code_graph_h_finding');
    f.addQuery('run', runId);
    f.addQuery('rule.rule_id', 'PERF-QUERY-IN-LOOP');
    f.setLimit(1);
    f.query();
    if (!f.next()) { out('PERF-QUERY-IN-LOOP finding of run 1 not found'); return false; }
    var fid = f.getUniqueValue();
    var key = String(f.getValue('finding_key') || '');

    /* refusals */
    var noReason = tools.decideFinding(reqId, fid, 'ignored', '');
    got.no_reason_ok = noReason.ok;
    got.no_reason_msg = noReason.message;
    var two = tools.decideFinding(reqId, 'a,b', 'ignored', 'debug only');
    got.two_ok = two.ok;

    /* positive case */
    var ok = tools.decideFinding(reqId, fid, 'ignored', 'debug only');
    got.decide_ok = ok.ok;
    got.decide_msg = ok.message;
    var decId = ok.data && ok.data.decision_sys_id ? String(ok.data.decision_sys_id) : '';
    var dec = new GlideRecord('x_snc_code_graph_h_decision');
    got.decision_found = !!decId && dec.get(decId);
    got.decision_active = got.decision_found && dec.getValue('active') === '1';
    got.decision_team = got.decision_found && dec.getValue('team') === teamId;
    got.decision_value = got.decision_found ? dec.getValue('decision') : '';
    got.decision_key = got.decision_found && dec.getValue('finding_key') === key;
    var f1 = new GlideRecord('x_snc_code_graph_h_finding');
    f1.get(fid);
    got.finding_linked = !!decId && String(f1.getValue('decision') || '') === decId;
    var ia = new GlideAggregate('x_snc_code_graph_h_interaction');
    ia.addQuery('request', reqId);
    ia.addQuery('type', 'finding_decision');
    ia.addAggregate('COUNT');
    ia.query();
    got.decision_traces = ia.next() ? parseInt(ia.getAggregate('COUNT'), 10) || 0 : 0;

    /* second request, same artefact / entry point / team: decision applied automatically */
    var start = tools.startRequest(APP, 'script_include', siId, 'CGHP dec run 2');
    got.start2_ok = start.ok;
    if (!start.ok) { out('startRequest 2: ' + start.message); return false; }
    var req2 = start.data.request_sys_id;
    var r2 = new GlideRecord('x_snc_code_graph_h_request');
    r2.get(req2);
    r2.setValue('assignment_group', teamId);
    r2.update();
    got.ep2_ok = tools.setEntryPoint(req2, 'script', 'scan').ok;
    var sa = tools.startAnalysis(req2, 'narrated');
    got.analysis2_ok = sa.ok;
    if (!sa.ok) { out('startAnalysis 2: ' + sa.message); return false; }
    r2 = new GlideRecord('x_snc_code_graph_h_request');
    r2.get(req2);
    got.status2 = r2.getValue('analysis_status');
    var run2 = String(r2.getValue('latest_run') || '');
    var f2 = new GlideRecord('x_snc_code_graph_h_finding');
    f2.addQuery('run', run2);
    f2.addQuery('rule.rule_id', 'PERF-QUERY-IN-LOOP');
    f2.setLimit(1);
    f2.query();
    got.run2_finding = f2.next();
    got.run2_linked = got.run2_finding && !!decId && String(f2.getValue('decision') || '') === decId;

    var res = tools.getResults(req2);
    got.results_ok = res.ok;
    var top = (res.data && res.data.top_findings) || [];
    got.top_count = top.length;
    var qilIdx = -1;
    var lastOther = -1;
    for (var i = 0; i < top.length; i++) {
        var isIgnored = !!(top[i].decision && top[i].decision.decision === 'ignored');
        if (top[i].rule_id === 'PERF-QUERY-IN-LOOP' && qilIdx === -1) {
            qilIdx = i;
            got.top_decision = top[i].decision ? top[i].decision.decision : '';
        }
        if (!isIgnored) lastOther = i;
    }
    got.qil_index = qilIdx;
    got.last_non_ignored_index = lastOther;

    out('');
    assertEqual({ name: 'lead is a team member', shouldbe: true, value: got.member });
    assertEqual({ name: 'ignored without reason refused', shouldbe: false, value: got.no_reason_ok });
    assertEqual({ name: 'refusal asks for a reason', shouldbe: true, value: String(got.no_reason_msg).indexOf('reason') !== -1 });
    assertEqual({ name: 'two findings at once refused', shouldbe: false, value: got.two_ok });
    assertEqual({ name: 'lead decision accepted', shouldbe: true, value: got.decide_ok });
    assertEqual({ name: 'decision record stored', shouldbe: true, value: got.decision_found });
    assertEqual({ name: 'decision active', shouldbe: true, value: got.decision_active });
    assertEqual({ name: 'decision team is the request group', shouldbe: true, value: got.decision_team });
    assertEqual({ name: 'decision value ignored', shouldbe: 'ignored', value: got.decision_value });
    assertEqual({ name: 'decision finding_key matches', shouldbe: true, value: got.decision_key });
    assertEqual({ name: 'finding linked to the decision', shouldbe: true, value: got.finding_linked });
    assertEqual({ name: 'finding_decision interaction traced', shouldbe: true, value: got.decision_traces >= 1 });
    assertEqual({ name: 'second analysis completed', shouldbe: 'completed', value: got.status2 });
    assertEqual({ name: 'second run PERF-QUERY-IN-LOOP found', shouldbe: true, value: got.run2_finding });
    assertEqual({ name: 'decision applied to the second run', shouldbe: true, value: got.run2_linked });
    assertEqual({ name: 'getResults ok', shouldbe: true, value: got.results_ok });
    assertEqual({ name: 'top finding decision ignored', shouldbe: 'ignored', value: got.top_decision });
    assertEqual({ name: 'ignored finding after non-ignored findings', shouldbe: true, value: qilIdx >= 0 && qilIdx > lastOther });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })
    }
)
