import '@servicenow/sdk/global'
import { Test } from '@servicenow/sdk/core'

// Runs as the ATF runner (admin), like the engine fixture test. The fixture Script Include is created with an ATF
// recordInsert step (a scoped script may not insert into sys_script_include); ATF rolls everything back.
// Creates 4 requests in total (per-user daily rate limit).
Test(
    {
        $id: Now.ID['cghp_corr_test'],
        name: 'CGHP Proto 1 - Engine correctness test',
        description:
            'Inserts fixture Script Include CGHPCorrFixA and runs CGHPEngine on it. T4: entry top with max_depth 2 - a2 is cut, sibling b1 still analysed, run truncated (max_depth) with exactly one hard_stop. O1/O3: entry boom with max_nodes 5 - 3 unresolved leaves do not consume the analysed budget (run complete) and no jump stays pending_user. T7: nested function code is not attributed to inner, and two identical in-loop calls on one line give one PERF-QUERY-IN-LOOP finding and one trigger point. T5: completed -> running and draft -> completed by a plain update are refused by the guard BR (rule STATE).',
        failOnServerError: false,
    },
    (atf) => {
        atf.server.recordInsert({
            $id: Now.ID['cghp_corr_si_a'],
            table: 'sys_script_include',
            fieldValues: {
                name: 'CGHPCorrFixA',
                api_name: 'x_snc_code_graph_h.CGHPCorrFixA',
                access: 'package_private',
                active: true,
                client_callable: false,
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
                script: `var CGHPCorrFixA = Class.create();
CGHPCorrFixA.prototype = {
  initialize: function() {},
  top: function() { this.a1(); this.b1(); },
  a1: function() { this.a2(); },
  a2: function() { this.a3(); },
  a3: function() { var g = new GlideRecord('x_snc_code_graph_h_rule'); g.query(); },
  b1: function() { var h = new GlideRecord('x_snc_code_graph_h_rule'); h.addQuery('active', true); h.setLimit(5); h.query(); while (h.next()) { gs.info('x'); } },
  dup: function() { for (var i = 0; i < 2; i++) { var q = new GlideRecord('x_snc_code_graph_h_rule'); q.get('a'); q.get('b'); } },
  inner: function() { function nested() { var z = new GlideRecord('x_snc_code_graph_h_rule'); z.query(); } return 1; },
  boom: function() { new CGHPMissingOne().x(); new CGHPMissingTwo().y(); new CGHPMissingThree().z(); this.b1(); this.dup(); },
  type: 'CGHPCorrFixA'
};`,
            },
            assert: 'record_successfully_inserted',
        })

        // ---------- 1) T4: depth limit cuts one branch only ----------
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_corr_t4'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    /* Leftover guard: a fixture left behind by an earlier run (ATF rollback failure) would be resolved by name */
    var LEFTOVER_SI = ['CGHPCorrFixA'];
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
    var si = new GlideRecord('sys_script_include');
    si.addQuery('name', 'CGHPCorrFixA');
    si.orderByDesc('sys_created_on');
    si.setLimit(1);
    si.query();
    if (!si.next()) { stepResult.setOutputMessage('Fixture CGHPCorrFixA not found'); return false; }
    var siId = si.getUniqueValue();

    function count(table, query) {
        var ga = new GlideAggregate(table);
        ga.addEncodedQuery(query);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    }

    var req = new GlideRecord('x_snc_code_graph_h_request');
    req.initialize();
    req.setValue('short_description', 'ATF correctness T4');
    req.setValue('application', APP);
    req.setValue('artefact_type', 'script_include');
    req.setValue('artefact_table', 'sys_script_include');
    req.setValue('artefact', siId);
    req.setValue('max_depth', 2);
    var reqId = req.insert();
    if (!reqId) { stepResult.setOutputMessage('Request insert blocked'); return false; }
    var ep = new GlideRecord('x_snc_code_graph_h_entry_point');
    ep.initialize();
    ep.setValue('request', reqId);
    ep.setValue('field_name', 'script');
    ep.setValue('function_name', 'top');
    ep.setValue('language', 'server');
    ep.setValue('role', 'body');
    ep.setValue('ep_order', 10);
    if (!ep.insert()) { stepResult.setOutputMessage('Entry point insert blocked'); return false; }
    req = new GlideRecord('x_snc_code_graph_h_request');
    req.get(reqId);
    req.setValue('analysis_status', 'running');
    req.update();

    var res = new x_snc_code_graph_h.CGHPEngine().run(reqId);
    if (!res.ok || !res.data.run_sys_id) { stepResult.setOutputMessage('Engine run failed: ' + res.message); return false; }
    var runId = res.data.run_sys_id;
    var R = 'run=' + runId;
    var N = 'x_snc_code_graph_h_node';
    var run = new GlideRecord('x_snc_code_graph_h_run');
    run.get(runId);
    req = new GlideRecord('x_snc_code_graph_h_request');
    req.get(reqId);
    var got = {
        run_status: run.getValue('status'),
        reason: run.getValue('truncated_reason'),
        req_status: req.getValue('analysis_status'),
        top: count(N, R + '^node_type=analysed^function_name=top'),
        a1: count(N, R + '^node_type=analysed^function_name=a1'),
        b1: count(N, R + '^node_type=analysed^function_name=b1'),
        a2: count(N, R + '^node_type=analysed^function_name=a2'),
        a3: count(N, R + '^node_type=analysed^function_name=a3'),
        skipped_jumps: count('x_snc_code_graph_h_jump', R + '^status=skipped'),
        pending_jumps: count('x_snc_code_graph_h_jump', R + '^status=pending_user'),
        hard_stops: count('x_snc_code_graph_h_interaction', 'request=' + reqId + '^type=hard_stop')
    };
    stepResult.setOutputMessage(JSON.stringify(got));
    outputs.table = 'x_snc_code_graph_h_run';
    outputs.record_id = runId;

    assertEqual({ name: 'run truncated', shouldbe: 'truncated', value: got.run_status });
    assertEqual({ name: 'truncated_reason max_depth', shouldbe: 'max_depth', value: got.reason });
    assertEqual({ name: 'request truncated', shouldbe: 'truncated', value: got.req_status });
    assertEqual({ name: 'top analysed', shouldbe: 1, value: got.top });
    assertEqual({ name: 'a1 analysed', shouldbe: 1, value: got.a1 });
    assertEqual({ name: 'sibling b1 analysed', shouldbe: 1, value: got.b1 });
    assertEqual({ name: 'a2 not analysed (depth 2)', shouldbe: 0, value: got.a2 });
    assertEqual({ name: 'a3 not analysed', shouldbe: 0, value: got.a3 });
    assertEqual({ name: 'depth-cut jump skipped', shouldbe: true, value: got.skipped_jumps >= 1 });
    assertEqual({ name: 'no pending_user jumps', shouldbe: 0, value: got.pending_jumps });
    assertEqual({ name: 'exactly one hard_stop', shouldbe: 1, value: got.hard_stops });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // ---------- 2) O1 + O3: leaves do not consume max_nodes, leaf jumps end skipped ----------
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_corr_o1_o3'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    var si = new GlideRecord('sys_script_include');
    si.addQuery('name', 'CGHPCorrFixA');
    si.orderByDesc('sys_created_on');
    si.setLimit(1);
    si.query();
    if (!si.next()) { stepResult.setOutputMessage('Fixture CGHPCorrFixA not found'); return false; }
    var siId = si.getUniqueValue();

    function count(table, query) {
        var ga = new GlideAggregate(table);
        ga.addEncodedQuery(query);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    }

    var req = new GlideRecord('x_snc_code_graph_h_request');
    req.initialize();
    req.setValue('short_description', 'ATF correctness O1O3');
    req.setValue('application', APP);
    req.setValue('artefact_type', 'script_include');
    req.setValue('artefact_table', 'sys_script_include');
    req.setValue('artefact', siId);
    req.setValue('max_nodes', 5);
    var reqId = req.insert();
    if (!reqId) { stepResult.setOutputMessage('Request insert blocked'); return false; }
    var ep = new GlideRecord('x_snc_code_graph_h_entry_point');
    ep.initialize();
    ep.setValue('request', reqId);
    ep.setValue('field_name', 'script');
    ep.setValue('function_name', 'boom');
    ep.setValue('language', 'server');
    ep.setValue('role', 'body');
    ep.setValue('ep_order', 10);
    if (!ep.insert()) { stepResult.setOutputMessage('Entry point insert blocked'); return false; }
    req = new GlideRecord('x_snc_code_graph_h_request');
    req.get(reqId);
    req.setValue('analysis_status', 'running');
    req.update();

    var res = new x_snc_code_graph_h.CGHPEngine().run(reqId);
    if (!res.ok || !res.data.run_sys_id) { stepResult.setOutputMessage('Engine run failed: ' + res.message); return false; }
    var runId = res.data.run_sys_id;
    var R = 'run=' + runId;
    var N = 'x_snc_code_graph_h_node';
    var J = 'x_snc_code_graph_h_jump';
    var run = new GlideRecord('x_snc_code_graph_h_run');
    run.get(runId);
    req = new GlideRecord('x_snc_code_graph_h_request');
    req.get(reqId);
    var got = {
        run_status: run.getValue('status'),
        node_count: parseInt(run.getValue('node_count'), 10) || 0,
        req_status: req.getValue('analysis_status'),
        analysed: count(N, R + '^node_type=analysed'),
        unresolved: count(N, R + '^node_type=unresolved'),
        pending_jumps: count(J, R + '^status=pending_user'),
        skipped_leaf_jumps: count(J, R + '^status=skipped^to_node.node_type=unresolved')
    };
    stepResult.setOutputMessage(JSON.stringify(got));
    outputs.table = 'x_snc_code_graph_h_request';
    outputs.record_id = reqId;

    assertEqual({ name: 'run complete (leaves are free)', shouldbe: 'complete', value: got.run_status });
    assertEqual({ name: 'request completed', shouldbe: 'completed', value: got.req_status });
    assertEqual({ name: 'analysed nodes boom, b1, dup', shouldbe: 3, value: got.analysed });
    assertEqual({ name: 'unresolved leaves', shouldbe: 3, value: got.unresolved });
    assertEqual({ name: 'run.node_count counts all nodes', shouldbe: 6, value: got.node_count });
    assertEqual({ name: 'no pending_user jumps after finish', shouldbe: 0, value: got.pending_jumps });
    assertEqual({ name: 'leaf jumps skipped', shouldbe: 3, value: got.skipped_leaf_jumps });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // ---------- 3) T7: exclusive slices and dedupe ----------
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_corr_t7'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    var si = new GlideRecord('sys_script_include');
    si.addQuery('name', 'CGHPCorrFixA');
    si.orderByDesc('sys_created_on');
    si.setLimit(1);
    si.query();
    if (!si.next()) { stepResult.setOutputMessage('Fixture CGHPCorrFixA not found'); return false; }
    var siId = si.getUniqueValue();

    function count(table, query) {
        var ga = new GlideAggregate(table);
        ga.addEncodedQuery(query);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    }
    function addEntry(reqId, fn, order) {
        var ep = new GlideRecord('x_snc_code_graph_h_entry_point');
        ep.initialize();
        ep.setValue('request', reqId);
        ep.setValue('field_name', 'script');
        ep.setValue('function_name', fn);
        ep.setValue('language', 'server');
        ep.setValue('role', 'body');
        ep.setValue('ep_order', order);
        return !!ep.insert();
    }

    var req = new GlideRecord('x_snc_code_graph_h_request');
    req.initialize();
    req.setValue('short_description', 'ATF correctness T7');
    req.setValue('application', APP);
    req.setValue('artefact_type', 'script_include');
    req.setValue('artefact_table', 'sys_script_include');
    req.setValue('artefact', siId);
    var reqId = req.insert();
    if (!reqId) { stepResult.setOutputMessage('Request insert blocked'); return false; }
    if (!addEntry(reqId, 'inner', 10) || !addEntry(reqId, 'dup', 20)) {
        stepResult.setOutputMessage('Entry point insert blocked');
        return false;
    }
    req = new GlideRecord('x_snc_code_graph_h_request');
    req.get(reqId);
    req.setValue('analysis_status', 'running');
    req.update();

    var res = new x_snc_code_graph_h.CGHPEngine().run(reqId);
    if (!res.ok || !res.data.run_sys_id) { stepResult.setOutputMessage('Engine run failed: ' + res.message); return false; }
    var runId = res.data.run_sys_id;
    var R = 'run=' + runId;
    var N = 'x_snc_code_graph_h_node';
    var F = 'x_snc_code_graph_h_finding';
    var T = 'x_snc_code_graph_h_trigger';
    var run = new GlideRecord('x_snc_code_graph_h_run');
    run.get(runId);
    var got = {
        run_status: run.getValue('status'),
        inner_analysed: count(N, R + '^node_type=analysed^function_name=inner'),
        nested_nodes: count(N, R + '^function_name=nested'),
        inner_findings: count(F, R + '^node.function_name=inner'),
        inner_triggers: count(T, R + '^node.function_name=inner'),
        dup_analysed: count(N, R + '^node_type=analysed^function_name=dup'),
        dup_query_in_loop: count(F, R + '^rule.rule_id=PERF-QUERY-IN-LOOP'),
        dup_triggers: count(T, R + '^node.function_name=dup')
    };
    stepResult.setOutputMessage(JSON.stringify(got));
    outputs.table = 'x_snc_code_graph_h_run';
    outputs.record_id = runId;

    assertEqual({ name: 'run complete', shouldbe: 'complete', value: got.run_status });
    assertEqual({ name: 'inner analysed', shouldbe: 1, value: got.inner_analysed });
    assertEqual({ name: 'nested function not reached', shouldbe: 0, value: got.nested_nodes });
    assertEqual({ name: 'no findings attributed to inner', shouldbe: 0, value: got.inner_findings });
    assertEqual({ name: 'no trigger points attributed to inner', shouldbe: 0, value: got.inner_triggers });
    assertEqual({ name: 'dup analysed', shouldbe: 1, value: got.dup_analysed });
    assertEqual({ name: 'one PERF-QUERY-IN-LOOP (deduped)', shouldbe: 1, value: got.dup_query_in_loop });
    assertEqual({ name: 'one trigger point for dup (deduped)', shouldbe: 1, value: got.dup_triggers });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })

        // ---------- 4) T5: status transitions outside the engine are refused ----------
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_corr_t5'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var APP = '3ea29ff83b341b908d00512a85e45a8c';
    var REQ = 'x_snc_code_graph_h_request';

    function count(table, query) {
        var ga = new GlideAggregate(table);
        ga.addEncodedQuery(query);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    }
    function statusOf(id) {
        var r = new GlideRecord(REQ);
        return r.get(id) ? r.getValue('analysis_status') : '';
    }

    // Completed request from step 2
    var done = new GlideRecord(REQ);
    done.addQuery('short_description', 'ATF correctness O1O3');
    done.orderByDesc('sys_created_on');
    done.setLimit(1);
    done.query();
    if (!done.next()) { stepResult.setOutputMessage('Completed request from step 2 not found'); return false; }
    var doneId = done.getUniqueValue();
    var before = done.getValue('analysis_status');
    done.setValue('analysis_status', 'running');
    done.update();
    var afterDone = statusOf(doneId);

    // Fresh draft request
    var si = new GlideRecord('sys_script_include');
    si.addQuery('name', 'CGHPCorrFixA');
    si.orderByDesc('sys_created_on');
    si.setLimit(1);
    si.query();
    if (!si.next()) { stepResult.setOutputMessage('Fixture CGHPCorrFixA not found'); return false; }
    var draft = new GlideRecord(REQ);
    draft.initialize();
    draft.setValue('short_description', 'ATF correctness T5');
    draft.setValue('application', APP);
    draft.setValue('artefact_type', 'script_include');
    draft.setValue('artefact_table', 'sys_script_include');
    draft.setValue('artefact', si.getUniqueValue());
    var draftId = draft.insert();
    if (!draftId) { stepResult.setOutputMessage('Request insert blocked'); return false; }
    draft = new GlideRecord(REQ);
    draft.get(draftId);
    draft.setValue('analysis_status', 'completed');
    draft.update();
    var afterDraft = statusOf(draftId);

    var got = {
        done_before: before,
        done_after: afterDone,
        draft_after: afterDraft,
        blocked: count('x_snc_code_graph_h_interaction', 'requestIN' + doneId + ',' + draftId + '^type=rule_violation_blocked^rule=STATE')
    };
    stepResult.setOutputMessage(JSON.stringify(got));

    assertEqual({ name: 'step 2 request was completed', shouldbe: 'completed', value: got.done_before });
    assertEqual({ name: 'completed -> running refused', shouldbe: 'completed', value: got.done_after });
    assertEqual({ name: 'draft -> completed refused', shouldbe: 'draft', value: got.draft_after });
    assertEqual({ name: 'STATE blocks logged', shouldbe: true, value: got.blocked >= 2 });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })
    }
)
