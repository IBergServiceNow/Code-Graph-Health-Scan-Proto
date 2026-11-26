import '@servicenow/sdk/global'
import { Test } from '@servicenow/sdk/core'
import { analystRole } from '../security/roles.now'

// script_include_admin role (needed to read Script Include artefacts, S1)
const SCRIPT_INCLUDE_ADMIN_ROLE = 'af19ae3e0a0a0b580182fee3baf519a9'

Test(
    {
        $id: Now.ID['cghp_log_correlation_test'],
        name: 'CGHP Proto 1 - Log correlation test',
        description:
            'As an impersonated analyst (analyst + script_include_admin, not admin), analyses the fixture SI CGHPLogFixture.work (PERF-QUERY-IN-LOOP, query trigger point on x_snc_code_graph_h_rule) and calls CGHPAgentTools.correlateLogs against fixture log rows (Slow Scripts, App Log, Transactions) inserted before impersonation. Transactions are read through the admin-created Global bridge global.CGHPTxnMetrics. Asserts: with elevated_log_metrics=false the Slow Scripts and Transactions sources are skipped for no read access and no evidence is stored (Option A); a 365-day window is refused (max 30); skip is accepted; with elevation on, exact Slow Scripts / App Log evidence and Transaction evidence on the trigger point are stored without samples, the finding is confirmed, an elevated_log_read interaction is traced, request fields are updated, re-correlation does not duplicate evidence and getResults exposes runtime_evidence.',
        failOnServerError: false,
    },
    (atf) => {
        // ---------- fixtures (ATF runner / admin, before impersonation) ----------
        // Scoped scripts cannot insert into these global tables, hence recordInsert steps.
        const si = atf.server.recordInsert({
            $id: Now.ID['cghp_lc_fx_si'],
            table: 'sys_script_include',
            fieldValues: {
                name: 'CGHPLogFixture',
                api_name: 'x_snc_code_graph_h.CGHPLogFixture',
                access: 'package_private',
                active: true,
                client_callable: false,
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
                script: `var CGHPLogFixture = Class.create();
CGHPLogFixture.prototype = {
  initialize: function() {},
  work: function() {
    var g = new GlideRecord('x_snc_code_graph_h_app_team');
    g.addQuery('active', true);
    g.setLimit(10);
    g.query();
    while (g.next()) {
      var r = new GlideRecord('x_snc_code_graph_h_rule');
      r.get(g.getValue('team'));
    }
    return true;
  },
  type: 'CGHPLogFixture'
};`,
            },
            assert: 'record_successfully_inserted',
        })

        // Log tables mark these columns read-only in the dictionary, so security is not enforced
        // for these admin-only fixture inserts (the analyst steps below keep full security).
        atf.server.recordInsert({
            $id: Now.ID['cghp_lc_fx_script_pattern'],
            table: 'sys_script_pattern',
            fieldValues: {
                script_source_table: 'sys_script_include',
                script_source: si.record_id,
                script_scope: '3ea29ff83b341b908d00512a85e45a8c',
                label: 'CGHP log fixture',
                average: 1500,
                total: '1970-01-01 00:01:00',
                count: 40,
            },
            enforceSecurity: false,
            assert: 'record_successfully_inserted',
        })

        atf.server.recordInsert({
            $id: Now.ID['cghp_lc_fx_app_log'],
            table: 'syslog_app_scope',
            fieldValues: {
                script_artifact_table: 'sys_script_include',
                script_artifact: si.record_id,
                level: '2',
                message: 'CGHP log fixture error',
                source: 'CGHPLogFixture',
                sys_scope: '3ea29ff83b341b908d00512a85e45a8c',
            },
            enforceSecurity: false,
            assert: 'record_successfully_inserted',
        })

        // Transactions are read through the admin-created Global bridge global.CGHPTxnMetrics.
        atf.server.recordInsert({
            $id: Now.ID['cghp_lc_fx_transaction'],
            table: 'syslog_transaction',
            fieldValues: {
                table: 'x_snc_code_graph_h_rule',
                url: '/cghp_log_fixture',
                response_time: 2000,
                business_rule_time: 800,
                business_rule_count: 12,
                sql_time: 300,
            },
            enforceSecurity: false,
            assert: 'record_successfully_inserted',
        })

        // ---------- analyst (non-admin) ----------
        atf.server.createUser({
            $id: Now.ID['cghp_lc_user'],
            firstName: 'CGHP',
            lastName: 'Log Correlation Test',
            roles: [analystRole, SCRIPT_INCLUDE_ADMIN_ROLE],
        })

        atf.server.runServerSideScript({
            $id: Now.ID['cghp_lc_sequence'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    /* Leftover guard: a fixture left behind by an earlier run (ATF rollback failure) would be resolved by name */
    var LEFTOVER_SI = ['CGHPLogFixture'];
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
    var PROP = 'x_snc_code_graph_h.security.elevated_log_metrics';
    var got = {};
    function out(m) { stepResult.setOutputMessage((m ? 'FAILED: ' + m + ' | ' : '') + JSON.stringify(got)); }

    if (gs.hasRole('admin')) { got.error = 'runs as admin'; out('step runs as admin, not as the analyst'); return false; }
    if (!gs.hasRole('x_snc_code_graph_h.analyst')) { out('test user lacks analyst role'); return false; }

    var tools = new x_snc_code_graph_h.CGHPAgentTools();

    function countEv(runId, q) {
        var ga = new GlideAggregate('x_snc_code_graph_h_evidence');
        ga.addQuery('run', runId);
        if (q) ga.addEncodedQuery(q);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    }
    function latestRun(reqId) {
        var r = new GlideRecord('x_snc_code_graph_h_request');
        return r.get(reqId) ? String(r.getValue('latest_run') || '') : '';
    }
    function findSource(res, table) {
        var list = (res && res.data && res.data.sources) || [];
        for (var i = 0; i < list.length; i++) { if (list[i].source === table) return list[i]; }
        return null;
    }

    var result = true;
    try {
        /* elevation off for the Option A path */
        gs.setProperty(PROP, 'false');
        got.prop_off = gs.getProperty(PROP);
        if (got.prop_off !== 'false') { out('could not set ' + PROP + ' to false'); return false; }

        /* fixture SI (inserted by the recordInsert step) */
        var fx = new GlideRecord('sys_script_include');
        fx.addQuery('name', 'CGHPLogFixture');
        fx.orderByDesc('sys_created_on');
        fx.setLimit(1);
        fx.query();
        if (!fx.next()) { out('fixture CGHPLogFixture not found'); return false; }
        var siId = fx.getUniqueValue();

        var start = tools.startRequest(APP, 'script_include', siId, 'CGHP log own');
        got.start_ok = start.ok;
        if (!start.ok) { out('startRequest: ' + start.message); return false; }
        var reqId = start.data.request_sys_id;
        var ep = tools.setEntryPoint(reqId, 'script', 'work');
        got.ep_ok = ep.ok;
        if (!ep.ok) { out('setEntryPoint: ' + ep.message); return false; }
        var sa = tools.startAnalysis(reqId, 'narrated');
        got.analysis_ok = sa.ok;
        if (!sa.ok) { out('startAnalysis: ' + sa.message); return false; }
        var runId = latestRun(reqId);
        if (!runId) { out('no latest run'); return false; }

        /* a) Option A: no read access, nothing stored */
        var r1 = tools.correlateLogs(reqId, '7');
        got.r1_ok = r1.ok;
        got.r1_msg = r1.message;
        var ss1 = findSource(r1, 'sys_script_pattern');
        got.r1_slow_status = ss1 ? ss1.status : '';
        got.r1_slow_reason = ss1 ? ss1.reason || '' : '';
        var tx1 = findSource(r1, 'syslog_transaction');
        got.r1_txn_status = tx1 ? tx1.status : 'missing';
        got.r1_txn_reason = tx1 ? tx1.reason || '' : '';
        got.r1_evidence = countEv(runId, '');

        /* a2) the saved log_window trace keeps the skip reason (used by results and reports) */
        var lw = new GlideRecord('x_snc_code_graph_h_interaction');
        lw.addQuery('request', reqId);
        lw.addQuery('type', 'log_window');
        lw.orderByDesc('sys_created_on');
        lw.setLimit(1);
        lw.query();
        got.trace_slow_reason = '';
        if (lw.next()) {
            var lwp = {};
            try { lwp = JSON.parse(lw.getValue('payload') || '{}'); } catch (pe) { lwp = {}; }
            var lws = lwp.sources || [];
            for (var lwi = 0; lwi < lws.length; lwi++) {
                if (lws[lwi].source === 'sys_script_pattern') { got.trace_slow_reason = lws[lwi].reason || ''; break; }
            }
        }

        /* b) window cap */
        var rCap = tools.correlateLogs(reqId, '365');
        got.cap_ok = rCap.ok;

        /* c) skip */
        var rSkip = tools.correlateLogs(reqId, 'skip');
        got.skip_ok = rSkip.ok;

        /* d) elevation on */
        gs.setProperty(PROP, 'true');
        got.prop_on = gs.getProperty(PROP);
        var r2 = tools.correlateLogs(reqId, '7');
        got.r2_ok = r2.ok;
        got.r2_msg = r2.message;
        got.r2_elevated = !!(r2.data && r2.data.elevated === true);
        got.ev_total_r2 = countEv(runId, '');
        got.ev_slow = countEv(runId, 'source_table=sys_script_pattern^confidence=exact^hit_count=40^avg_ms=1500');
        got.ev_applog = countEv(runId, 'source_table=syslog_app_scope^error_count>=1');
        /* Transactions via the Global bridge global.CGHPTxnMetrics (real traffic may average in, so no exact values) */
        got.ev_txn = countEv(runId, 'source_table=syslog_transaction^trigger_pointISNOTEMPTY^br_count>0');
        var txs = findSource(r2, 'syslog_transaction');
        got.txn_status = txs ? txs.status : 'missing';
        got.txn_reason = txs ? txs.reason || '' : '';
        got.ev_with_sample = countEv(runId, 'masked_sampleISNOTEMPTY');

        var f = new GlideRecord('x_snc_code_graph_h_finding');
        f.addQuery('run', runId);
        f.addQuery('rule.rule_id', 'PERF-QUERY-IN-LOOP');
        f.setLimit(1);
        f.query();
        got.finding_status = f.next() ? f.getValue('runtime_status') : 'missing';

        var ia = new GlideAggregate('x_snc_code_graph_h_interaction');
        ia.addQuery('request', reqId);
        ia.addQuery('type', 'elevated_log_read');
        ia.addAggregate('COUNT');
        ia.query();
        got.elevated_reads = ia.next() ? parseInt(ia.getAggregate('COUNT'), 10) || 0 : 0;

        var rq = new GlideRecord('x_snc_code_graph_h_request');
        rq.get(reqId);
        got.req_confirmed = parseInt(rq.getValue('findings_confirmed'), 10) || 0;
        got.req_window = parseInt(rq.getValue('log_window_days'), 10) || 0;

        /* e) idempotency */
        var r3 = tools.correlateLogs(reqId, '7');
        got.r3_ok = r3.ok;
        got.ev_total_r3 = countEv(runId, '');

        /* f) results */
        var res = tools.getResults(reqId);
        got.results_ok = res.ok;
        var rte = (res.data && res.data.runtime_evidence) || {};
        got.rte_correlated = rte.correlated === true;
        got.rte_items = (rte.items || []).length;
        var top = (res.data && res.data.top_findings) || [];
        got.top_status = 'missing';
        for (var i = 0; i < top.length; i++) {
            if (top[i].rule_id === 'PERF-QUERY-IN-LOOP') { got.top_status = top[i].runtime_status; break; }
        }
    } catch (e) {
        got.exception = String(e && e.message ? e.message : e);
        result = false;
    } finally {
        gs.setProperty(PROP, 'false');
        got.prop_restored = gs.getProperty(PROP);
    }

    out(result ? '' : 'exception');
    if (!result) return false;

    assertEqual({ name: 'a) correlate with elevation off ok', shouldbe: true, value: got.r1_ok });
    assertEqual({ name: 'a) Slow Scripts skipped', shouldbe: 'skipped', value: got.r1_slow_status });
    assertEqual({ name: 'a) skip reason no read access', shouldbe: true, value: got.r1_slow_reason.indexOf('no read access') !== -1 });
    assertEqual({ name: 'a) Transactions skipped', shouldbe: 'skipped', value: got.r1_txn_status });
    assertEqual({ name: 'a) Transactions skip reason no read access', shouldbe: true, value: got.r1_txn_reason.indexOf('no read access') !== -1 });
    assertEqual({ name: 'a) no evidence without access', shouldbe: 0, value: got.r1_evidence });
    assertEqual({ name: 'a2) skip reason saved in the log_window trace', shouldbe: true, value: got.trace_slow_reason.indexOf('no read access') !== -1 });
    assertEqual({ name: 'b) 365 day window refused', shouldbe: false, value: got.cap_ok });
    assertEqual({ name: 'c) skip accepted', shouldbe: true, value: got.skip_ok });
    assertEqual({ name: 'd) elevation property on', shouldbe: 'true', value: got.prop_on });
    assertEqual({ name: 'd) correlate elevated ok', shouldbe: true, value: got.r2_ok });
    assertEqual({ name: 'd) result flagged elevated', shouldbe: true, value: got.r2_elevated });
    assertEqual({ name: 'd) exact Slow Scripts evidence (40 hits, 1500 ms)', shouldbe: true, value: got.ev_slow >= 1 });
    assertEqual({ name: 'd) App Log evidence', shouldbe: true, value: got.ev_applog >= 1 });
    assertEqual({ name: 'd) Transactions source used', shouldbe: 'used', value: got.txn_status });
    assertEqual({ name: 'd) Transaction evidence on a trigger point (br_count > 0)', shouldbe: true, value: got.ev_txn >= 1 });
    assertEqual({ name: 'd) no masked samples stored', shouldbe: 0, value: got.ev_with_sample });
    assertEqual({ name: 'd) PERF-QUERY-IN-LOOP confirmed', shouldbe: 'confirmed', value: got.finding_status });
    assertEqual({ name: 'd) elevated read traced', shouldbe: true, value: got.elevated_reads >= 1 });
    assertEqual({ name: 'd) request findings_confirmed', shouldbe: true, value: got.req_confirmed >= 1 });
    assertEqual({ name: 'd) request log_window_days', shouldbe: 7, value: got.req_window });
    assertEqual({ name: 'e) re-correlation ok', shouldbe: true, value: got.r3_ok });
    assertEqual({ name: 'e) no duplicate evidence', shouldbe: got.ev_total_r2, value: got.ev_total_r3 });
    assertEqual({ name: 'f) getResults ok', shouldbe: true, value: got.results_ok });
    assertEqual({ name: 'f) runtime_evidence correlated', shouldbe: true, value: got.rte_correlated });
    assertEqual({ name: 'f) runtime_evidence items', shouldbe: true, value: got.rte_items >= 1 });
    assertEqual({ name: 'f) top finding confirmed', shouldbe: 'confirmed', value: got.top_status });
    assertEqual({ name: 'property restored', shouldbe: 'false', value: got.prop_restored });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })
    }
)
