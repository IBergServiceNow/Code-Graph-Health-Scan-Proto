import '@servicenow/sdk/global'
import { Test } from '@servicenow/sdk/core'
import { analystRole, viewerRole } from '../security/roles.now'

// script_include_admin role (needed to read Script Include artefacts, S1)
const SCRIPT_INCLUDE_ADMIN_ROLE = 'af19ae3e0a0a0b580182fee3baf519a9'

Test(
    {
        $id: Now.ID['cghp_graph_test'],
        name: 'CGHP Proto 1 - Graph test',
        description:
            'As an impersonated analyst (analyst + script_include_admin, not admin), analyses fixture SI CGHPGraphFixture.top (top -> loopy with r.get in a while loop, top -> calm) and verifies CGHPGraphService.getGraph: request/run ids match latest_run, node and edge counts match the run records, top/loopy/calm nodes exist with top as entry, internal edges reference existing nodes, a query trigger in a loop on the rule table, PERF-QUERY-IN-LOOP on loopy, hot path starts at top and contains loopy, no raw source in the payload; a foreign-team request and a foreign run are refused (S2); a viewer outside the team gets Request not found.',
        failOnServerError: false,
    },
    (atf) => {
        // ---------- fixtures (ATF runner / admin, before impersonation) ----------
        // Scoped scripts cannot insert into sys_script_include, hence a recordInsert step.
        atf.server.recordInsert({
            $id: Now.ID['cghp_gr_fx_si'],
            table: 'sys_script_include',
            fieldValues: {
                name: 'CGHPGraphFixture',
                api_name: 'x_snc_code_graph_h.CGHPGraphFixture',
                access: 'package_private',
                active: true,
                client_callable: false,
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
                script: `var CGHPGraphFixture = Class.create();
CGHPGraphFixture.prototype = {
  initialize: function() {},
  top: function() {
    this.loopy();
    this.calm();
  },
  loopy: function() {
    var g = new GlideRecord('x_snc_code_graph_h_app_team');
    g.addQuery('active', true);
    g.setLimit(10);
    g.query();
    while (g.next()) {
      var r = new GlideRecord('x_snc_code_graph_h_rule');
      r.get(g.getValue('team'));
    }
  },
  calm: function() {
    return 1;
  },
  type: 'CGHPGraphFixture'
};`,
            },
            assert: 'record_successfully_inserted',
        })

        // Foreign-team request with a completed run (admin, plain GlideRecord on app tables)
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_gr_foreign_setup'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    /* Leftover guard: a fixture left behind by an earlier run (ATF rollback failure) would be resolved by name */
    var LEFTOVER_SI = ['CGHPGraphFixture'];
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
    req.setValue('short_description', 'CGHP graph foreign');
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
    if (!runId) { stepResult.setOutputMessage('Foreign run insert failed'); return false; }
    var r2 = new GlideRecord('x_snc_code_graph_h_request');
    r2.get(reqId);
    r2.setValue('latest_run', runId);
    r2.update();
    outputs.table = 'x_snc_code_graph_h_request';
    outputs.record_id = reqId;
    stepResult.setOutputMessage(JSON.stringify({ foreign_request: reqId, number: r2.getValue('number'), foreign_run: runId }));
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // ---------- analyst (non-admin) ----------
        atf.server.createUser({
            $id: Now.ID['cghp_gr_analyst'],
            firstName: 'CGHP',
            lastName: 'Graph Analyst',
            roles: [analystRole, SCRIPT_INCLUDE_ADMIN_ROLE],
        })

        atf.server.runServerSideScript({
            $id: Now.ID['cghp_gr_analyst_checks'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    var got = {};
    function out(m) { stepResult.setOutputMessage((m ? 'FAILED: ' + m + ' | ' : '') + JSON.stringify(got)); }
    function count(table, runId) {
        var ga = new GlideAggregate(table);
        ga.addQuery('run', runId);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    }

    if (gs.hasRole('admin')) { got.error = 'runs as admin'; out('step runs as admin, not as the analyst'); return false; }
    if (!gs.hasRole('x_snc_code_graph_h.analyst')) { out('test user lacks analyst role'); return false; }

    /* fixture SI and foreign request (plain reads) */
    var si = new GlideRecord('sys_script_include');
    si.addQuery('name', 'CGHPGraphFixture');
    si.orderByDesc('sys_created_on');
    si.setLimit(1);
    si.query();
    if (!si.next()) { out('fixture CGHPGraphFixture not found'); return false; }
    var siId = si.getUniqueValue();
    var fr = new GlideRecord('x_snc_code_graph_h_request');
    fr.addQuery('short_description', 'CGHP graph foreign');
    fr.orderByDesc('sys_created_on');
    fr.setLimit(1);
    fr.query();
    if (!fr.next()) { out('foreign request not found'); return false; }
    var foreignId = fr.getUniqueValue();
    var foreignRunId = String(fr.getValue('latest_run') || '');

    /* analysis */
    var tools = new x_snc_code_graph_h.CGHPAgentTools();
    var start = tools.startRequest(APP, 'script_include', siId, 'CGHP graph own');
    got.start_ok = start.ok;
    if (!start.ok) { out('startRequest: ' + start.message); return false; }
    var reqId = start.data.request_sys_id || start.data.sys_id;
    var ep = tools.setEntryPoint(reqId, 'script', 'top');
    got.ep_ok = ep.ok;
    if (!ep.ok) { out('setEntryPoint: ' + ep.message); return false; }
    var sa = tools.startAnalysis(reqId, 'narrated');
    got.analysis_ok = sa.ok;
    if (!sa.ok) { out('startAnalysis: ' + sa.message); return false; }
    outputs.table = 'x_snc_code_graph_h_request';
    outputs.record_id = reqId;

    var own = new GlideRecord('x_snc_code_graph_h_request');
    own.get(reqId);
    var latestRun = String(own.getValue('latest_run') || '');

    var svc = new x_snc_code_graph_h.CGHPGraphService();
    var g = svc.getGraph(reqId);
    got.graph_ok = g.ok;
    got.graph_msg = g.message;
    if (!g.ok) { out('getGraph: ' + g.message); return false; }
    var d = g.data;

    /* a) ids and source */
    got.req_match = !!(d.request && d.request.sys_id === reqId);
    got.run_match = !!(d.run && latestRun && d.run.sys_id === latestRun);
    got.source = d.source;

    /* b) counts */
    got.nodes = d.nodes.length;
    got.edges = d.edges.length;
    got.db_nodes = count('x_snc_code_graph_h_node', latestRun);
    got.db_jumps = count('x_snc_code_graph_h_jump', latestRun);
    got.capped_nodes = !!d.capped.nodes;
    got.capped_edges = !!d.capped.edges;

    /* c) labels and entry */
    var ids = {};
    var byLabel = {};
    for (var i = 0; i < d.nodes.length; i++) {
        var n = d.nodes[i];
        ids[n.id] = true;
        if (!byLabel[n.label] || (n.node_type === 'analysed' && byLabel[n.label].node_type !== 'analysed')) byLabel[n.label] = n;
    }
    var topNode = byLabel['top'] || null;
    var loopyNode = byLabel['loopy'] || null;
    var calmNode = byLabel['calm'] || null;
    got.has_top = !!topNode;
    got.has_loopy = !!loopyNode;
    got.has_calm = !!calmNode;
    got.top_entry = !!(topNode && topNode.entry === true);

    /* d) edges */
    got.internal_edges = 0;
    got.dangling_edges = 0;
    for (var e = 0; e < d.edges.length; e++) {
        var ed = d.edges[e];
        if (ed.kind === 'internal') got.internal_edges++;
        if (!ed.from || !ed.to || !ids[ed.from] || !ids[ed.to]) got.dangling_edges++;
    }

    /* e) triggers */
    got.triggers = d.triggers.length;
    got.loop_query_rule = false;
    for (var t = 0; t < d.triggers.length; t++) {
        var tr = d.triggers[t];
        if (tr.operation === 'query' && tr.table === 'x_snc_code_graph_h_rule' && tr.in_loop === true) got.loop_query_rule = true;
    }

    /* f) findings */
    got.findings = d.findings.length;
    got.qil_on_loopy = false;
    got.bad_code = 0;
    for (var f = 0; f < d.findings.length; f++) {
        var fd = d.findings[f];
        if (fd.rule_id === 'PERF-QUERY-IN-LOOP' && loopyNode && fd.node_id === loopyNode.id) got.qil_on_loopy = true;
        if (fd.code !== undefined && fd.code !== null && (typeof fd.code !== 'string' || fd.code.length > 201)) got.bad_code++;
    }

    /* g) hot path */
    got.hot_path = d.hot_path;
    got.hot_starts_top = !!(topNode && d.hot_path.length > 0 && d.hot_path[0] === topNode.id);
    got.hot_has_loopy = !!(loopyNode && d.hot_path.indexOf(loopyNode.id) !== -1);
    got.bad_hot_nodes = 0;
    for (var h = 0; h < d.hot_nodes.length; h++) if (!ids[d.hot_nodes[h]]) got.bad_hot_nodes++;

    /* h) no raw source */
    var json = JSON.stringify(d);
    got.has_class_create = json.indexOf('Class.create') !== -1;
    got.has_set_limit = json.indexOf('g.setLimit(10)') !== -1;

    /* i) S2 */
    var fg = svc.getGraph(foreignId);
    got.foreign_ok = fg.ok;
    got.foreign_msg = fg.message;
    var mg = svc.getGraph(reqId, foreignRunId);
    got.foreign_run_ok = mg.ok;
    got.foreign_run_reason = mg.data ? mg.data.reason : '';

    delete got.hot_path;
    got.hot_len = d.hot_path.length;
    out('');

    assertEqual({ name: 'getGraph ok', shouldbe: true, value: got.graph_ok });
    assertEqual({ name: 'a) request sys_id matches', shouldbe: true, value: got.req_match });
    assertEqual({ name: 'a) run is request latest_run', shouldbe: true, value: got.run_match });
    assertEqual({ name: 'a) source run', shouldbe: 'run', value: got.source });
    assertEqual({ name: 'b) node count matches run', shouldbe: got.capped_nodes ? true : got.db_nodes, value: got.capped_nodes ? true : got.nodes });
    assertEqual({ name: 'b) edge count matches run jumps', shouldbe: got.capped_edges ? true : got.db_jumps, value: got.capped_edges ? true : got.edges });
    assertEqual({ name: 'c) node top present', shouldbe: true, value: got.has_top });
    assertEqual({ name: 'c) node loopy present', shouldbe: true, value: got.has_loopy });
    assertEqual({ name: 'c) node calm present', shouldbe: true, value: got.has_calm });
    assertEqual({ name: 'c) top is entry', shouldbe: true, value: got.top_entry });
    assertEqual({ name: 'd) at least one internal edge', shouldbe: true, value: got.internal_edges >= 1 });
    assertEqual({ name: 'd) every edge references existing nodes', shouldbe: 0, value: got.dangling_edges });
    assertEqual({ name: 'e) at least one trigger', shouldbe: true, value: got.triggers >= 1 });
    assertEqual({ name: 'e) query trigger in loop on rule table', shouldbe: true, value: got.loop_query_rule });
    assertEqual({ name: 'f) PERF-QUERY-IN-LOOP on loopy', shouldbe: true, value: got.qil_on_loopy });
    assertEqual({ name: 'f) finding code strings <= 201 chars', shouldbe: 0, value: got.bad_code });
    assertEqual({ name: 'g) hot path starts at top', shouldbe: true, value: got.hot_starts_top });
    assertEqual({ name: 'g) hot path contains loopy', shouldbe: true, value: got.hot_has_loopy });
    assertEqual({ name: 'g) hot nodes exist', shouldbe: 0, value: got.bad_hot_nodes });
    assertEqual({ name: 'h) no Class.create in payload', shouldbe: false, value: got.has_class_create });
    assertEqual({ name: 'h) no raw source line in payload', shouldbe: false, value: got.has_set_limit });
    assertEqual({ name: 'i) foreign request refused', shouldbe: false, value: got.foreign_ok });
    assertEqual({ name: 'i) foreign request message', shouldbe: 'Request not found.', value: got.foreign_msg });
    assertEqual({ name: 'i) foreign run refused', shouldbe: false, value: got.foreign_run_ok });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // ---------- viewer outside the team ----------
        atf.server.createUser({
            $id: Now.ID['cghp_gr_viewer'],
            firstName: 'CGHP',
            lastName: 'Graph Viewer',
            roles: [viewerRole],
        })

        atf.server.runServerSideScript({
            $id: Now.ID['cghp_gr_viewer_checks'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var got = {};
    if (gs.hasRole('x_snc_code_graph_h.analyst')) { stepResult.setOutputMessage('viewer unexpectedly has analyst role'); return false; }
    /* own request of the analyst step, passed via that step's output (sys_atf_step of the analyst checks) */
    var reqId = steps('ec3ae6f1c35642dd902bdbffa3be6504').record_id;
    if (!reqId) { stepResult.setOutputMessage('own request id not passed from the analyst step'); return false; }
    var g = new x_snc_code_graph_h.CGHPGraphService().getGraph(reqId);
    got.req = reqId;
    got.ok = g.ok;
    got.msg = g.message;
    stepResult.setOutputMessage(JSON.stringify(got));
    assertEqual({ name: 'viewer outside team refused', shouldbe: false, value: got.ok });
    assertEqual({ name: 'viewer refusal message', shouldbe: 'Request not found.', value: got.msg });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })
    }
)
