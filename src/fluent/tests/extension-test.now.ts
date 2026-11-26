import '@servicenow/sdk/global'
import { Test } from '@servicenow/sdk/core'
import { analystRole } from '../security/roles.now'

// script_include_admin role (needed to read Script Include artefacts, S1)
const SCRIPT_INCLUDE_ADMIN_ROLE = 'af19ae3e0a0a0b580182fee3baf519a9'

// R6 extension test. The out-of-scope (boundary) Script Include is the out-of-box global ArrayUtil
// (public, readable with script_include_admin) instead of a test-created global SI: the ATF runner's
// current application is this app, so creating a global-scope sys_script_include from the test is not
// guaranteed to be allowed. The fixture calls new global.ArrayUtil().contains() / .unique().
Test(
    {
        $id: Now.ID['cghp_ext_test'],
        name: 'CGHP Proto 1 - Extension test',
        description:
            'R6 boundary extensions. Fixture SIs CGHPExtFixture (entry: global ArrayUtil.contains boundary, dynamic this[k], this.more; more: dynamic this[m], global ArrayUtil.unique boundary) and CGHPExtTarget.go. With max_boundary_extensions=2, as an impersonated analyst (analyst + script_include_admin): the narrated run pauses on the boundary; decideJump is refused (Decide Extension); bulk "add all" is blocked under R6; add analyses ArrayUtil.contains (user_add, boundary_decision); the unresolved this[k] pause refuses a malformed and an unknown target, then accepts CGHPExtTarget.go (user_asserted, unresolved_assertion); the cap is then reached so the remaining leaves in more are not paused (one hard_stop R6 interaction, run finished, no pending_user jump); getResults counts extensions_used 2 / cap 2; the graph marks user edges and user_added nodes. A second request skips every extension pause (user_skip, skipped) and ends with extensions_used 0.',
        failOnServerError: false,
    },
    (atf) => {
        // ---------- fixtures (ATF runner / admin, before impersonation) ----------
        // Scoped scripts cannot insert into sys_script_include, hence recordInsert steps.
        atf.server.recordInsert({
            $id: Now.ID['cghp_ext_fx_si'],
            table: 'sys_script_include',
            fieldValues: {
                name: 'CGHPExtFixture',
                api_name: 'x_snc_code_graph_h.CGHPExtFixture',
                access: 'package_private',
                active: true,
                client_callable: false,
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
                script: `var CGHPExtFixture = Class.create();
CGHPExtFixture.prototype = {
  initialize: function() {},
  entry: function() {
    new global.ArrayUtil().contains([], 1);
    var k = 'CGHPExtTarget';
    var o = new this[k]();
    this.more();
  },
  more: function() {
    var m = 'X';
    new this[m]();
    new global.ArrayUtil().unique([]);
  },
  type: 'CGHPExtFixture'
};`,
            },
            assert: 'record_successfully_inserted',
        })

        atf.server.recordInsert({
            $id: Now.ID['cghp_ext_fx_target'],
            table: 'sys_script_include',
            fieldValues: {
                name: 'CGHPExtTarget',
                api_name: 'x_snc_code_graph_h.CGHPExtTarget',
                access: 'package_private',
                active: true,
                client_callable: false,
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
                script: `var CGHPExtTarget = Class.create();
CGHPExtTarget.prototype = {
  initialize: function() {},
  go: function() {
    var q = new GlideRecord('x_snc_code_graph_h_rule');
    q.query();
  },
  type: 'CGHPExtTarget'
};`,
            },
            assert: 'record_successfully_inserted',
        })

        // Extension cap 2 (admin, before impersonation; ATF rolls the property back)
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_ext_cap2'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    /* Leftover guard: a fixture left behind by an earlier run (ATF rollback failure) would be resolved by name */
    var LEFTOVER_SI = ['CGHPExtFixture', 'CGHPExtTarget'];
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

    var PROP = 'x_snc_code_graph_h.limits.max_boundary_extensions';
    gs.setProperty(PROP, '2');
    var v = String(gs.getProperty(PROP, ''));
    stepResult.setOutputMessage(PROP + '=' + v);
    assertEqual({ name: 'max_boundary_extensions is 2', shouldbe: '2', value: v });
    return v === '2';
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // ---------- analyst (non-admin) ----------
        atf.server.createUser({
            $id: Now.ID['cghp_ext_analyst'],
            firstName: 'CGHP',
            lastName: 'Extension Analyst',
            roles: [analystRole, SCRIPT_INCLUDE_ADMIN_ROLE],
        })

        atf.server.runServerSideScript({
            $id: Now.ID['cghp_ext_sequence'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    var got = {};
    function out(m) { stepResult.setOutputMessage((m ? 'FAILED: ' + m + ' | ' : '') + JSON.stringify(got)); }
    function has(s, part) { return String(s || '').indexOf(part) !== -1; }
    function count(table, q) {
        var ga = new GlideAggregate(table);
        ga.addEncodedQuery(q);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    }
    function reqInfo(reqId) {
        var r = new GlideRecord('x_snc_code_graph_h_request');
        if (!r.get(reqId)) return { status: '', run: '' };
        return { status: String(r.getValue('analysis_status') || ''), run: String(r.getValue('latest_run') || '') };
    }
    function pending(runId) {
        var run = new GlideRecord('x_snc_code_graph_h_run');
        if (!runId || !run.get(runId)) return null;
        var raw = String(run.getValue('pending_decision') || '');
        if (!raw) return null;
        try { return JSON.parse(raw); } catch (e) { return null; }
    }
    function jumpField(jumpId, field) {
        var j = new GlideRecord('x_snc_code_graph_h_jump');
        return (jumpId && j.get(jumpId)) ? String(j.getValue(field) || '') : '';
    }

    if (gs.hasRole('admin')) { got.error = 'runs as admin'; out('step runs as admin, not as the analyst'); return false; }
    if (!gs.hasRole('x_snc_code_graph_h.analyst')) { out('test user lacks analyst role'); return false; }

    /* fixtures (plain reads) */
    var fx = new GlideRecord('sys_script_include');
    fx.addQuery('name', 'CGHPExtFixture');
    fx.orderByDesc('sys_created_on');
    fx.setLimit(1);
    fx.query();
    if (!fx.next()) { out('fixture CGHPExtFixture not found'); return false; }
    var siId = fx.getUniqueValue();
    var au = new GlideRecord('sys_script_include');
    au.addQuery('name', 'ArrayUtil');
    au.addQuery('sys_scope', 'global');
    au.setLimit(1);
    au.query();
    if (!au.next()) { out('global ArrayUtil not found'); return false; }
    var auId = au.getUniqueValue();

    var t = new x_snc_code_graph_h.CGHPAgentTools();
    var IX = 'x_snc_code_graph_h_interaction';
    var JUMP = 'x_snc_code_graph_h_jump';
    var NODE = 'x_snc_code_graph_h_node';

    /* ===== request 1: add / assert / cap ===== */
    var s1 = t.startRequest(APP, 'script_include', siId, 'CGHP ext own');
    got.start_ok = s1.ok;
    if (!s1.ok) { out('startRequest: ' + s1.message); return false; }
    var req = s1.data.request_sys_id || s1.data.sys_id;
    var ep = t.setEntryPoint(req, 'script', 'entry');
    got.ep_ok = ep.ok;
    if (!ep.ok) { out('setEntryPoint: ' + ep.message); return false; }

    /* 1) boundary pause */
    var sa = t.startAnalysis(req, 'narrated');
    got.p1_ok = sa.ok;
    var ri = reqInfo(req);
    var runId = ri.run;
    got.p1_status = ri.status;
    var p1 = pending(runId);
    got.p1_type = p1 ? p1.type : '';
    got.p1_kind = p1 ? p1.kind : '';
    got.p1_cap = p1 ? p1.cap : null;
    var boundaryJump = p1 ? String(p1.jump || p1.jump_sys_id || '') : '';

    /* 2) decideJump refused while an extension is pending */
    var dj = t.decideJump(req, 'continue');
    got.p2_ok = dj.ok;
    got.p2_guard = has(dj.message, 'Decide Extension');

    /* 3) bulk add refused under R6 */
    var bulk = t.decideExtension(req, 'add all', '');
    got.p3_ok = bulk.ok;
    got.p3_blocked = count(IX, 'request=' + req + '^type=rule_violation_blocked^rule=R6');
    var p3 = pending(runId);
    got.p3_kept = !!(p3 && String(p3.jump || p3.jump_sys_id || '') === boundaryJump);

    /* 4) add the boundary */
    var add = t.decideExtension(req, 'add', '');
    got.p4_ok = add.ok;
    got.p4_msg = add.ok ? '' : add.message;
    got.p4_jump_decision = jumpField(boundaryJump, 'decision');
    got.p4_user_add = count(JUMP, 'run=' + runId + '^decision=user_add');
    got.p4_ix = count(IX, 'request=' + req + '^type=boundary_decision');
    got.p4_used = count(JUMP, 'run=' + runId + '^decisionINuser_add,user_asserted');

    /* 5) unresolved pause: malformed, unknown, then a valid target */
    ri = reqInfo(req);
    got.p5_status = ri.status;
    var p5 = pending(runId);
    got.p5_type = p5 ? p5.type : '';
    got.p5_kind = p5 ? p5.kind : '';
    got.p5_used = p5 ? p5.used : null;
    var unresolvedJump = p5 ? String(p5.jump || p5.jump_sys_id || '') : '';
    var bad = t.decideExtension(req, 'assert', 'not a name!');
    got.p5_bad_ok = bad.ok;
    var pb = pending(runId);
    got.p5_bad_kept = !!(pb && String(pb.jump || pb.jump_sys_id || '') === unresolvedJump);
    var miss = t.decideExtension(req, 'assert', 'CGHPMissingXyz');
    got.p5_miss_ok = miss.ok;
    got.p5_miss_msg = has(miss.message, 'Script Include not found.');
    var pm = pending(runId);
    got.p5_miss_kept = !!(pm && String(pm.jump || pm.jump_sys_id || '') === unresolvedJump);
    var asr = t.decideExtension(req, 'assert', 'CGHPExtTarget.go');
    got.p5_ok = asr.ok;
    got.p5_msg = asr.ok ? '' : asr.message;
    got.p5_asserted = count(JUMP, 'run=' + runId + '^reachability=user_asserted^decision=user_asserted');
    got.p5_ix = count(IX, 'request=' + req + '^type=unresolved_assertion');
    got.p5_used_after = count(JUMP, 'run=' + runId + '^decisionINuser_add,user_asserted');

    /* 6) cap reached: no more pauses, run finished */
    ri = reqInfo(req);
    got.p6_status = ri.status;
    got.p6_finished = ri.status === 'completed' || ri.status === 'truncated' || ri.status === 'partial';
    got.p6_hard_stop = count(IX, 'request=' + req + '^type=hard_stop^rule=R6');
    got.p6_pending_user = count(JUMP, 'run=' + runId + '^status=pending_user');
    got.p6_contains_analysed = count(NODE, 'run=' + runId + '^artefact=' + auId + '^function_name=contains^node_type=analysed');
    got.p6_go_analysed = count(NODE, 'run=' + runId + '^function_name=go^node_type=analysed');
    got.p6_more_analysed = count(NODE, 'run=' + runId + '^function_name=more^node_type=analysed');
    got.p6_unique_analysed = count(NODE, 'run=' + runId + '^artefact=' + auId + '^function_name=unique^node_type=analysed');

    /* 7) results */
    var res = t.getResults(req);
    got.p7_ok = res.ok;
    var counts = (res.data && res.data.counts) || {};
    got.p7_used = counts.extensions_used;
    got.p7_cap = counts.extensions_cap;

    /* 8) graph */
    var g = new x_snc_code_graph_h.CGHPGraphService().getGraph(req);
    got.p8_ok = g.ok;
    got.p8_user_edges = 0;
    got.p8_user_nodes = 0;
    if (g.ok && g.data) {
        var edges = g.data.edges || [];
        for (var e = 0; e < edges.length; e++) {
            if (edges[e].reachability === 'user_asserted' || edges[e].decision === 'user_add') got.p8_user_edges++;
        }
        var nodes = g.data.nodes || [];
        for (var n = 0; n < nodes.length; n++) { if (nodes[n].user_added === true) got.p8_user_nodes++; }
    }

    /* ===== request 2: skip every extension pause ===== */
    var s2 = t.startRequest(APP, 'script_include', siId, 'CGHP ext skip');
    got.s2_start_ok = s2.ok;
    if (!s2.ok) { out('startRequest 2: ' + s2.message); return false; }
    var req2 = s2.data.request_sys_id || s2.data.sys_id;
    got.s2_ep_ok = t.setEntryPoint(req2, 'script', 'entry').ok;
    got.s2_analysis_ok = t.startAnalysis(req2, 'narrated').ok;
    var ri2 = reqInfo(req2);
    var run2 = ri2.run;
    var q1 = pending(run2);
    got.s2_first_kind = q1 ? q1.kind : '';
    var firstJump = q1 ? String(q1.jump || q1.jump_sys_id || '') : '';
    got.s2_skips = 0;
    got.s2_skip_fail = 0;
    for (var loop = 0; loop < 5; loop++) {
        ri2 = reqInfo(req2);
        if (ri2.status !== 'awaiting_user') break;
        var pq = pending(run2);
        if (!pq || pq.type !== 'extension') break;
        var sk = t.decideExtension(req2, 'skip', '');
        if (sk.ok) got.s2_skips++; else got.s2_skip_fail++;
        if (loop === 0) {
            got.s2_first_ok = sk.ok;
            got.s2_first_decision = jumpField(firstJump, 'decision');
            got.s2_first_status = jumpField(firstJump, 'status');
        }
    }
    ri2 = reqInfo(req2);
    got.s2_status = ri2.status;
    var res2 = t.getResults(req2);
    got.s2_used = (res2.data && res2.data.counts) ? res2.data.counts.extensions_used : null;
    got.s2_user_skip = count(JUMP, 'run=' + run2 + '^decision=user_skip^status=skipped');

    outputs.table = 'x_snc_code_graph_h_request';
    outputs.record_id = req;
    out('');

    assertEqual({ name: '1) startAnalysis ok', shouldbe: true, value: got.p1_ok });
    assertEqual({ name: '1) request awaiting_user', shouldbe: 'awaiting_user', value: got.p1_status });
    assertEqual({ name: '1) pending type extension', shouldbe: 'extension', value: got.p1_type });
    assertEqual({ name: '1) pending kind boundary', shouldbe: 'boundary', value: got.p1_kind });
    assertEqual({ name: '2) decideJump refused', shouldbe: false, value: got.p2_ok });
    assertEqual({ name: '2) guard names Decide Extension', shouldbe: true, value: got.p2_guard });
    assertEqual({ name: '3) add all refused', shouldbe: false, value: got.p3_ok });
    assertEqual({ name: '3) R6 rule_violation_blocked traced', shouldbe: true, value: got.p3_blocked >= 1 });
    assertEqual({ name: '3) pending kept after bulk', shouldbe: true, value: got.p3_kept });
    assertEqual({ name: '4) add ok', shouldbe: true, value: got.p4_ok });
    assertEqual({ name: '4) boundary jump decision user_add', shouldbe: 'user_add', value: got.p4_jump_decision });
    assertEqual({ name: '4) user_add jump exists', shouldbe: true, value: got.p4_user_add >= 1 });
    assertEqual({ name: '4) boundary_decision interaction', shouldbe: true, value: got.p4_ix >= 1 });
    assertEqual({ name: '4) extensions used 1', shouldbe: 1, value: got.p4_used });
    assertEqual({ name: '5) second pause awaiting_user', shouldbe: 'awaiting_user', value: got.p5_status });
    assertEqual({ name: '5) pending type extension', shouldbe: 'extension', value: got.p5_type });
    assertEqual({ name: '5) pending kind unresolved', shouldbe: 'unresolved', value: got.p5_kind });
    assertEqual({ name: '5) pending used 1', shouldbe: 1, value: parseInt(got.p5_used, 10) });
    assertEqual({ name: '5) malformed target refused', shouldbe: false, value: got.p5_bad_ok });
    assertEqual({ name: '5) pending kept after malformed', shouldbe: true, value: got.p5_bad_kept });
    assertEqual({ name: '5) unknown target refused', shouldbe: false, value: got.p5_miss_ok });
    assertEqual({ name: '5) unknown target message', shouldbe: true, value: got.p5_miss_msg });
    assertEqual({ name: '5) pending kept after unknown', shouldbe: true, value: got.p5_miss_kept });
    assertEqual({ name: '5) assert CGHPExtTarget.go ok', shouldbe: true, value: got.p5_ok });
    assertEqual({ name: '5) user_asserted jump', shouldbe: true, value: got.p5_asserted >= 1 });
    assertEqual({ name: '5) unresolved_assertion interaction', shouldbe: true, value: got.p5_ix >= 1 });
    assertEqual({ name: '5) extensions used 2', shouldbe: 2, value: got.p5_used_after });
    assertEqual({ name: '6) run finished (not awaiting_user)', shouldbe: true, value: got.p6_finished });
    assertEqual({ name: '6) one hard_stop R6 interaction', shouldbe: 1, value: got.p6_hard_stop });
    assertEqual({ name: '6) no pending_user jump', shouldbe: 0, value: got.p6_pending_user });
    assertEqual({ name: '6) ArrayUtil.contains analysed', shouldbe: true, value: got.p6_contains_analysed >= 1 });
    assertEqual({ name: '6) CGHPExtTarget.go analysed', shouldbe: true, value: got.p6_go_analysed >= 1 });
    assertEqual({ name: '6) more analysed', shouldbe: true, value: got.p6_more_analysed >= 1 });
    assertEqual({ name: '6) ArrayUtil.unique not analysed (cap)', shouldbe: 0, value: got.p6_unique_analysed });
    assertEqual({ name: '7) getResults ok', shouldbe: true, value: got.p7_ok });
    assertEqual({ name: '7) extensions_used 2', shouldbe: 2, value: parseInt(got.p7_used, 10) });
    assertEqual({ name: '7) extensions_cap 2', shouldbe: 2, value: parseInt(got.p7_cap, 10) });
    assertEqual({ name: '8) getGraph ok', shouldbe: true, value: got.p8_ok });
    assertEqual({ name: '8) user extension edge', shouldbe: true, value: got.p8_user_edges >= 1 });
    assertEqual({ name: '8) user_added node', shouldbe: true, value: got.p8_user_nodes >= 1 });
    assertEqual({ name: '9) skip request analysis ok', shouldbe: true, value: got.s2_analysis_ok });
    assertEqual({ name: '9) first pause boundary', shouldbe: 'boundary', value: got.s2_first_kind });
    assertEqual({ name: '9) first skip ok', shouldbe: true, value: got.s2_first_ok });
    assertEqual({ name: '9) skipped jump decision user_skip', shouldbe: 'user_skip', value: got.s2_first_decision });
    assertEqual({ name: '9) skipped jump status skipped', shouldbe: 'skipped', value: got.s2_first_status });
    assertEqual({ name: '9) no skip refused', shouldbe: 0, value: got.s2_skip_fail });
    assertEqual({ name: '9) skip request finished', shouldbe: true, value: got.s2_status !== 'awaiting_user' && got.s2_status !== '' });
    assertEqual({ name: '9) user_skip jumps recorded', shouldbe: true, value: got.s2_user_skip >= 2 });
    assertEqual({ name: '9) extensions_used 0', shouldbe: 0, value: parseInt(got.s2_used, 10) });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })
    }
)
