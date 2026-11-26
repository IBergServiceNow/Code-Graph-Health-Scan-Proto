import '@servicenow/sdk/global'
import { Test } from '@servicenow/sdk/core'
import { analystRole } from '../security/roles.now'

// script_include_admin role (needed to read Script Include artefacts, S1)
const SCRIPT_INCLUDE_ADMIN_ROLE = 'af19ae3e0a0a0b580182fee3baf519a9'

Test(
    {
        $id: Now.ID['cghp_agent_tools_test'],
        name: 'CGHP Proto 1 - Agent tool layer test',
        description:
            'As an impersonated analyst (analyst + script_include_admin, not admin), calls CGHPAgentTools through the guided sequence: list applications, list artefacts, start request on the fixture SI CGHPAgentFixture (inserted by a recordInsert step before impersonation), list entry points, refuse function all (R2), add canSeeRequest, refuse max depth 20 (R7), review summary, start analysis in step_through (continuing any pause). Asserts envelopes, finished or paused state, settings snapshot and traced interactions.',
        failOnServerError: true,
    },
    (atf) => {
        // O22: dedicated fixture SI (inserted as the ATF runner/admin before impersonation) so app code edits
        // cannot break this test. Scoped scripts cannot insert sys_script_include, hence a recordInsert step.
        atf.server.recordInsert({
            $id: Now.ID['cghp_at_fx_si'],
            table: 'sys_script_include',
            fieldValues: {
                name: 'CGHPAgentFixture',
                api_name: 'x_snc_code_graph_h.CGHPAgentFixture',
                access: 'package_private',
                active: true,
                client_callable: false,
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
                script: `var CGHPAgentFixture = Class.create();
CGHPAgentFixture.prototype = {
  initialize: function() {},
  canSeeRequest: function() {
    var g = new GlideRecord('x_snc_code_graph_h_rule');
    g.addQuery('active', true);
    g.setLimit(1);
    g.query();
    return g.hasNext();
  },
  type: 'CGHPAgentFixture'
};`,
            },
            assert: 'record_successfully_inserted',
        })

        atf.server.createUser({
            $id: Now.ID['cghp_at_user'],
            firstName: 'CGHP',
            lastName: 'Agent Tools Test',
            roles: [analystRole, SCRIPT_INCLUDE_ADMIN_ROLE],
        })

        atf.server.runServerSideScript({
            $id: Now.ID['cghp_at_sequence'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    /* Leftover guard: a fixture left behind by an earlier run (ATF rollback failure) would be resolved by name */
    var LEFTOVER_SI = ['CGHPAgentFixture'];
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
    var log = [];
    function note(m) { log.push(m); }
    function fail(m) { stepResult.setOutputMessage('FAILED: ' + m + ' | ' + log.join(' | ')); return false; }
    function isEnvelope(r) { return r && typeof r.ok === 'boolean' && typeof r.message === 'string' && r.data !== undefined; }

    // 0. Must run as the analyst, not as admin (proves S1 / Dynamic User behaviour)
    if (gs.hasRole('admin')) return fail('step runs as admin, not as the test analyst');
    if (!gs.hasRole('x_snc_code_graph_h.analyst')) return fail('test user lacks analyst role');
    note('user=' + gs.getUserName());

    var t = new x_snc_code_graph_h.CGHPAgentTools();

    // 1. List applications
    var apps = t.listApplications('Code Graph');
    if (!isEnvelope(apps) || !apps.ok) return fail('listApplications: ' + JSON.stringify(apps));
    if (JSON.stringify(apps.data).indexOf(APP) < 0) return fail('app not listed');
    note('apps ok');

    /* 1b. Paging contract: page/has_more/total present, page 2 does not repeat page 1 */
    var p1 = t.listApplications('', '1');
    if (!isEnvelope(p1) || !p1.ok) return fail('listApplications page 1: ' + JSON.stringify(p1));
    if (p1.data.page !== 1 || typeof p1.data.has_more !== 'boolean' || typeof p1.data.total !== 'number') {
        return fail('paging fields missing: ' + JSON.stringify({ page: p1.data.page, has_more: p1.data.has_more, total: p1.data.total }));
    }
    if (p1.data.apps.length > 20) return fail('page larger than 20');
    for (var c = 0; c < p1.data.apps.length; c++) {
        var cn = p1.data.apps[c].counts || {};
        var sum = 0;
        for (var ck in cn) { if (cn.hasOwnProperty(ck)) sum += (parseInt(cn[ck], 10) || 0); }
        if (sum <= 0) return fail('app without analysable scripts listed: ' + p1.data.apps[c].name);
    }
    if (p1.data.has_more) {
        var p2 = t.listApplications('', '2');
        if (!p2.ok || !p2.data.apps.length) return fail('page 2 empty although has_more');
        var firstIds = {};
        for (var a1 = 0; a1 < p1.data.apps.length; a1++) firstIds[p1.data.apps[a1].sys_id] = true;
        for (var a2 = 0; a2 < p2.data.apps.length; a2++) {
            if (firstIds[p2.data.apps[a2].sys_id]) return fail('page 2 repeats ' + p2.data.apps[a2].name);
        }
    }
    note('paging ok (total ' + p1.data.total + ', has_more ' + p1.data.has_more + ')');

    // 2. Fixture SI CGHPAgentFixture (inserted by the recordInsert step) - look it up, then list it
    var fx = new GlideRecord('sys_script_include');
    fx.addQuery('name', 'CGHPAgentFixture');
    fx.orderByDesc('sys_created_on');
    fx.setLimit(1);
    fx.query();
    if (!fx.next()) return fail('fixture CGHPAgentFixture not found');
    var fxId = fx.getUniqueValue();
    var arts = t.listArtefacts(APP, 'script_include', 'CGHPAgentFixture', '1');
    if (!isEnvelope(arts) || !arts.ok) return fail('listArtefacts: ' + JSON.stringify(arts));
    var items = arts.data.items || [];
    var si = null;
    for (var i = 0; i < items.length; i++) { if (items[i].name === 'CGHPAgentFixture' && items[i].sys_id === fxId) si = items[i]; }
    if (!si) return fail('CGHPAgentFixture not listed: ' + JSON.stringify(items));
    note('artefact ok');

    // 3. Start request
    var req = t.startRequest(APP, 'script_include', fxId, 'ATF agent tools test');
    if (!isEnvelope(req) || !req.ok) return fail('startRequest: ' + JSON.stringify(req));
    var reqId = req.data.request_sys_id || req.data.sys_id;
    if (!reqId) return fail('no request id: ' + JSON.stringify(req.data));
    note('request ' + req.data.number);

    // 4. List entry points: script field + canSeeRequest function
    var eps = t.listEntryPoints(reqId);
    if (!isEnvelope(eps) || !eps.ok) return fail('listEntryPoints: ' + JSON.stringify(eps));
    var epsJson = JSON.stringify(eps.data);
    if (epsJson.indexOf('canSeeRequest') < 0) return fail('canSeeRequest not offered');
    if (epsJson.indexOf('"script"') < 0) return fail('script field not offered');
    note('entry points ok');

    // 5. R2: "all" refused
    var bad = t.setEntryPoint(reqId, 'script', 'all');
    if (!isEnvelope(bad) || bad.ok !== false) return fail('"all" was not refused: ' + JSON.stringify(bad));
    note('R2 refused');

    // 6. Named function accepted
    var good = t.setEntryPoint(reqId, 'script', 'canSeeRequest');
    if (!isEnvelope(good) || !good.ok) return fail('canSeeRequest refused: ' + JSON.stringify(good));
    note('entry point added');

    // 7. R7: depth 20 refused
    var lim = t.setRequestLimits(reqId, '20', '');
    if (!isEnvelope(lim) || lim.ok !== false) return fail('depth 20 was not refused: ' + JSON.stringify(lim));
    note('R7 refused');

    // 8. Review summary
    var rev = t.getReviewSummary(reqId);
    if (!isEnvelope(rev) || !rev.ok) return fail('getReviewSummary: ' + JSON.stringify(rev));
    note('review ok');

    // 9. Start analysis (step_through)
    var start = t.startAnalysis(reqId, 'step_through');
    if (!isEnvelope(start) || !start.ok) return fail('startAnalysis: ' + JSON.stringify(start));
    note('started');

    // 10. Verify request state and trace (the engine now runs inline: finished or paused at a cross jump)
    var gr = new GlideRecord('x_snc_code_graph_h_request');
    if (!gr.get(reqId)) return fail('request not readable after start');
    var st0 = gr.getValue('analysis_status');
    if (['completed', 'partial', 'awaiting_user'].indexOf(st0) < 0) return fail('status=' + st0);
    var expectState = st0 === 'awaiting_user' ? '-5' : '3';
    if (gr.getValue('state') !== expectState) return fail('state=' + gr.getValue('state') + ' for status ' + st0);
    note('after start: ' + st0);
    var guard = 0;
    while (st0 === 'awaiting_user' && guard < 10) {
        var dj = t.decideJump(reqId, 'continue');
        if (!isEnvelope(dj) || !dj.ok) return fail('decideJump: ' + JSON.stringify(dj));
        gr = new GlideRecord('x_snc_code_graph_h_request');
        gr.get(reqId);
        st0 = gr.getValue('analysis_status');
        guard++;
    }
    if (guard > 0) {
        note('continued ' + guard + 'x');
        if (st0 !== 'completed') return fail('after continue status=' + st0);
        if (gr.getValue('state') !== '3') return fail('after continue state=' + gr.getValue('state'));
    }
    if (!gr.getValue('settings_snapshot')) return fail('no settings snapshot');
    if (gr.getValue('mode') !== 'step_through') return fail('mode=' + gr.getValue('mode'));

    function count(type) {
        var ga = new GlideAggregate('x_snc_code_graph_h_interaction');
        ga.addQuery('request', reqId);
        ga.addQuery('type', type);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) : 0;
    }
    var blocked = count('rule_violation_blocked');
    var snaps = count('settings_snapshot');
    var mode = count('choose_mode');
    note('blocked=' + blocked + ' snapshot=' + snaps + ' choose_mode=' + mode + ' counter=' + gr.getValue('blocked_attempts'));

    stepResult.setOutputMessage(log.join(' | '));
    assertEqual({ name: 'blocked attempts traced (R2 + R7)', shouldbe: 2, value: blocked });
    assertEqual({ name: 'blocked attempts counter', shouldbe: 2, value: parseInt(gr.getValue('blocked_attempts'), 10) });
    assertEqual({ name: 'settings snapshot traced', shouldbe: 1, value: snaps });
    assertEqual({ name: 'mode choice traced', shouldbe: 1, value: mode });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })
    }
)
