var CGHPLogCorrelator = Class.create();
CGHPLogCorrelator.prototype = {
    initialize: function () {
        this.rulebook = new CGHPRulebook();
        this.settings = new CGHPSettings();
    },

    /*
     * R9 log correlation, step 1 (option B "controlled elevation").
     * - Bounded to the analysis graph: only analysed nodes, trigger points (with a target table) and
     *   external nodes of the latest run are ever looked up. Nothing else is queried.
     * - Metrics only: message text, SQL examples, stack traces, URLs, bodies and headers are never
     *   read into the result or stored (stack_trace / executable_sql / example are used only as
     *   query filters). masked_sample stays empty.
     * - elevated (x_snc_code_graph_h.security.elevated_log_metrics = true): plain GlideRecord /
     *   GlideAggregate, traced as an elevated_log_read interaction. Otherwise GlideRecordSecure only
     *   (row loops, capped) after a table-level canRead() check.
     */

    T: {
        REQUEST: CGHPConstants.TABLES.request,
        RUN: CGHPConstants.TABLES.run,
        NODE: CGHPConstants.TABLES.node,
        TRIGGER: CGHPConstants.TABLES.trigger,
        FINDING: CGHPConstants.TABLES.finding,
        EVIDENCE: CGHPConstants.TABLES.evidence,
        RULE: CGHPConstants.TABLES.rule,
    },

    PREFIX: 'x_snc_code_graph_h.',
    RUN_DONE_STATUSES: ['complete', 'partial', 'truncated'],
    RUNTIME_ONLY_RULE: 'PERF-RUNTIME-ONLY',
    /** Coded threshold: an analysed node whose Slow Scripts average is >= 1000 ms and has no static finding gets a runtime-only finding. */
    RUNTIME_ONLY_MIN_AVG_MS: 1000,
    /** Row caps (non-elevated row loops; pattern tables also in elevated mode). */
    ROW_CAP: 200,
    TXN_ROW_CAP: 500,
    IN_CHUNK: 100,
    /** syslog level values (sys_choice syslog.level): 1 Warning, 2 Error, 3 Fatal. */
    WARN_LEVELS: '1,2,3',
    CONFIRMING: ['exact', 'strong', 'likely'],

    /**
     * Supported adapters in execution order (table = token in x_snc_code_graph_h.logs.sources).
     * syslog_transaction is read via the Global bridge global.CGHPTxnMetrics (admin-created, not shipped
     * with the app), because a direct cross-scope read needs a signed Restricted Caller Access record that
     * fails code signing on this instance. bridge: true -> the app never touches the table itself, so the
     * direct table checks are skipped and the adapter reports its own status.
     */
    ADAPTERS: [
        { table: 'sys_script_pattern', label: 'Slow Scripts', fn: '_slowScripts' },
        { table: 'syslog_app_scope', label: 'App Log Entries', fn: '_appLog' },
        { table: 'sys_query_pattern', label: 'Slow Queries', fn: '_slowQueries' },
        { table: 'syslog_transaction', label: 'Transactions', fn: '_transactions', bridge: true },
        { table: 'sys_outbound_http_log', label: 'Outbound HTTP', fn: '_outboundHttp' },
    ],
    /** Listed in logs.sources but not readable from this scope: always reported as skipped. */
    UNAVAILABLE: [
        { table: 'sysevent', label: 'Events' },
        { table: 'syslog_cancellation', label: 'Cancelled Transactions' },
    ],

    GENERIC_ERROR: 'Log correlation stopped because of an internal error. Details were logged.',

    /* ================================================================ public API */

    /**
     * Correlate runtime log metrics with the latest run of a request.
     * @param {string} requestSysId
     * @param {number|string} windowDays look-back window in days (1..logs.max_window_days)
     * @returns {{ok: boolean, message: string, data: Object}} never throws
     */
    correlate: function (requestSysId, windowDays) {
        try {
            return this._correlate(requestSysId, windowDays);
        } catch (e) {
            try {
                gs.error(
                    'Code Graph Health Scan log correlation error (request ' + requestSysId + '): ' +
                        (e && e.message ? e.message : e)
                );
            } catch (ignoreLog) {
                // logging must not break the error path
            }
            return this._env(false, this.GENERIC_ERROR, {});
        }
    },

    /* ================================================================ flow */

    _correlate: function (requestSysId, windowDays) {
        // 1. request + latest run
        var req = new GlideRecord(this.T.REQUEST);
        if (!requestSysId || !req.get(requestSysId)) return this._env(false, 'Request not found.', {});
        var reqId = req.getUniqueValue();
        if (!new CGHPSecurity().canSeeRequest(req)) {
            return this._env(false, 'You do not have access to this analysis request.', {});
        }
        var runId = String(req.getValue('latest_run') || '');
        var run = new GlideRecord(this.T.RUN);
        if (
            !runId ||
            !run.get(runId) ||
            String(run.getValue('request') || '') !== reqId ||
            this.RUN_DONE_STATUSES.indexOf(String(run.getValue('status') || '')) === -1
        ) {
            return this._env(false, 'Run the analysis first.', {});
        }

        // 2. settings
        var eff = this.settings.getEffective(null).values;
        if (!eff.logs_enabled) {
            return this._env(false, 'Log correlation is turned off (' + this.PREFIX + 'logs.enabled).', {});
        }
        var maxDays = eff.log_max_window_days;
        var days = parseInt(windowDays, 10);
        if (isNaN(days)) days = maxDays;
        if (days < 1) days = 1;
        if (days > maxDays) {
            var msg = 'The log window can only be made stricter. Ceiling: ' + maxDays + ' days (' + this.PREFIX +
                'logs.max_window_days).';
            this.rulebook.logBlocked(
                reqId,
                { rule: 'R9', message_id: 'MSG-R9', message: msg },
                { step: 's6_results', op: 'correlate_logs', requested: parseInt(windowDays, 10), ceiling: maxDays }
            );
            return this._env(false, msg, { window_days: parseInt(windowDays, 10), max_window_days: maxDays });
        }
        var configured = eff.log_sources || [];
        var elevated = eff.elevated_log_metrics === true;

        var end = new GlideDateTime();
        var start = new GlideDateTime();
        start.addDaysUTC(-days);

        var ctx = {
            reqId: reqId,
            runId: runId,
            elevated: elevated,
            start: start.getValue(),
            end: end.getValue(),
            days: days,
            evidence: [],
            graph: null,
            appId: String(req.getValue('application') || ''),
        };

        // 3. re-correlation: clear previous evidence and runtime results of this run
        this._reset(runId);

        // 4. graph scope
        ctx.graph = this._loadGraph(runId);

        // 5 + 6. sources
        var sources = [];
        var usedCount = 0;
        for (var i = 0; i < this.ADAPTERS.length; i++) {
            var a = this.ADAPTERS[i];
            var entry = { source: a.table, label: a.label, status: 'skipped', matches: 0 };
            if (configured.indexOf(a.table) === -1) {
                entry.reason = 'not listed in ' + this.PREFIX + 'logs.sources';
            } else if (!a.bridge && !this._tableExists(a.table)) {
                entry.reason = 'not available on this instance';
            } else if (!a.bridge && !elevated && !this._canRead(a.table)) {
                entry.reason = 'no read access (elevated log metrics are off)';
            } else {
                try {
                    var res = this[a.fn](ctx);
                    if (res && res.skip) {
                        entry.reason = res.skip;
                    } else {
                        entry.status = 'used';
                        entry.matches = res ? res.matches || 0 : 0;
                        usedCount++;
                    }
                } catch (adapterErr) {
                    // Java exceptions (e.g. cross-scope access denied) must not be inspected via .message in scope
                    var errText = '';
                    try {
                        errText = String(adapterErr);
                    } catch (ignoreText) {
                        errText = 'unknown error';
                    }
                    entry.reason = /ScopeAccess|Security restricted|not allowed|denied/i.test(errText)
                        ? 'access not granted (cross-scope / restricted caller access)'
                        : 'could not be read (details logged)';
                    try {
                        gs.error(
                            'Code Graph Health Scan log correlation: source ' + a.table + ' failed (request ' + reqId +
                                '): ' + errText
                        );
                    } catch (ignoreLog2) {
                        // never break the flow
                    }
                }
            }
            sources.push(entry);
        }
        for (var u = 0; u < this.UNAVAILABLE.length; u++) {
            sources.push({
                source: this.UNAVAILABLE[u].table,
                label: this.UNAVAILABLE[u].label,
                status: 'skipped',
                reason: 'not available in Proto 1',
                matches: 0,
            });
        }

        // 7. evidence rows (plain GlideRecord, engine-owned table)
        for (var e = 0; e < ctx.evidence.length; e++) this._insertEvidence(ctx, ctx.evidence[e]);

        // 8. finding runtime status
        var status = this._updateFindingStatus(ctx);

        // 9. runtime-only findings
        var runtimeOnly = this._addRuntimeOnly(ctx);

        // 10. run + request
        var r = new GlideRecord(this.T.RUN);
        if (r.get(runId)) {
            r.setValue('log_window_start', ctx.start);
            r.setValue('log_window_end', ctx.end);
            r.update();
        }
        var sev = this._severityCounts(runId);
        new CGHPEngine().saveRequestFields(reqId, {
            findings_confirmed: status.confirmed,
            findings_high: sev.high,
            findings_medium: sev.medium,
            findings_low: sev.low,
            log_window_days: days,
        });

        // 11. trace (R11)
        var graphItems = ctx.graph.nodes.length + ctx.graph.triggers.length + ctx.graph.externals.length;
        var usedList = [];
        var statusList = [];
        for (var s = 0; s < sources.length; s++) {
            if (sources[s].status === 'used') usedList.push(sources[s].source);
            var traced = { source: sources[s].source, status: sources[s].status, matches: sources[s].matches };
            // keep the skip reason so results and reports can say why a source was skipped
            if (sources[s].reason) traced.reason = String(sources[s].reason).substring(0, 160);
            statusList.push(traced);
        }
        if (elevated && usedCount > 0) {
            this.rulebook.logInteraction(
                reqId,
                'elevated_log_read',
                's6_results',
                'R9',
                { sources: usedList, window_days: days, run: runId },
                'Log metrics were read with elevated access for ' + graphItems + ' graph items.'
            );
        }
        var summary = 'Log correlation over the last ' + days + ' days: ' + ctx.evidence.length + ' evidence records from ' +
            usedCount + ' source(s); ' + status.confirmed + ' findings confirmed, ' + status.notObserved +
            ' not observed, ' + runtimeOnly + ' runtime-only finding(s) added.';
        if (usedCount === 0) summary += ' No log source could be read.';
        this.rulebook.logInteraction(
            reqId,
            'log_window',
            's6_results',
            'R9',
            { window_days: days, sources: statusList, evidence_count: ctx.evidence.length, elevated: elevated },
            summary
        );

        var data = {
            run_sys_id: runId,
            window_days: days,
            window_start: ctx.start,
            window_end: ctx.end,
            elevated: elevated,
            sources: sources,
            evidence_count: ctx.evidence.length,
            findings_confirmed: status.confirmed,
            findings_not_observed: status.notObserved,
            runtime_only_added: runtimeOnly,
        };
        // 12. report: new frozen version with the runtime evidence (never breaks the correlation)
        var report = this._generateReport(reqId, days);
        if (report) data.report = report;
        return this._env(true, summary, data);
    },

    /** New frozen report version after a successful correlation. @returns {{report_sys_id, version}|null} never throws */
    _generateReport: function (reqId, days) {
        try {
            var rep = new CGHPReportBuilder().generate(reqId, 'Log correlation (' + days + ' days)');
            if (rep && rep.ok && rep.data) return { report_sys_id: rep.data.report_sys_id, version: rep.data.version };
        } catch (e) {
            try {
                gs.error(String(e));
            } catch (ignoreLog) {
                // logging must not break the correlation
            }
        }
        return null;
    },

    /** Step 3: delete evidence + runtime-only findings of the run, reset runtime_status of the others. */
    _reset: function (runId) {
        var ev = new GlideRecord(this.T.EVIDENCE);
        ev.addQuery('run', runId);
        ev.deleteMultiple();

        var ro = new GlideRecord(this.T.FINDING);
        ro.addQuery('run', runId);
        var qc = ro.addQuery('finding_key', 'STARTSWITH', this.RUNTIME_ONLY_RULE + '|');
        qc.addOrCondition('runtime_status', 'runtime_only');
        ro.deleteMultiple();

        var f = new GlideRecord(this.T.FINDING);
        f.addQuery('run', runId);
        f.setValue('runtime_status', 'not_observed');
        f.updateMultiple();
    },

    /** Step 4: the only items log sources are ever queried for. */
    _loadGraph: function (runId) {
        var g = { nodes: [], byArtefact: {}, artefactKeys: [], triggers: [], externals: [], nodeIds: {} };
        var n = new GlideRecord(this.T.NODE);
        n.addQuery('run', runId);
        n.addQuery('node_type', 'IN', 'analysed,external');
        n.query();
        while (n.next()) {
            var type = n.getValue('node_type');
            var item = {
                id: n.getUniqueValue(),
                table: String(n.getValue('artefact_table') || ''),
                artefact: String(n.getValue('artefact') || ''),
                name: String(n.getValue('artefact_name') || ''),
                fn: String(n.getValue('function_name') || ''),
            };
            if (type === 'external') {
                g.externals.push(item);
                continue;
            }
            g.nodes.push(item);
            g.nodeIds[item.id] = item;
            if (!item.table || !item.artefact) continue;
            var key = item.table + '|' + item.artefact;
            if (!g.byArtefact[key]) {
                g.byArtefact[key] = [];
                g.artefactKeys.push(key);
            }
            g.byArtefact[key].push(item);
        }
        var t = new GlideRecord(this.T.TRIGGER);
        t.addQuery('run', runId);
        t.addNotNullQuery('target_table');
        t.query();
        while (t.next()) {
            var nodeId = String(t.getValue('node') || '');
            var owner = g.nodeIds[nodeId] || null;
            g.triggers.push({
                id: t.getUniqueValue(),
                node: nodeId,
                table: String(t.getValue('target_table') || ''),
                nodeName: owner ? owner.name : t.node.nil() ? '' : String(t.node.artefact_name || ''),
                nodeArtefact: owner ? owner.artefact : t.node.nil() ? '' : String(t.node.artefact || ''),
            });
        }
        return g;
    },

    /* ================================================================ adapters (metrics only) */

    /** a) Slow Scripts: exact match on script_source_table + script_source per analysed artefact. */
    _slowScripts: function (ctx) {
        var matches = 0;
        var keys = ctx.graph.artefactKeys;
        for (var i = 0; i < keys.length; i++) {
            var list = ctx.graph.byArtefact[keys[i]];
            var first = list[0];
            var gr = this._reader('sys_script_pattern', ctx);
            gr.addQuery('script_source_table', first.table);
            gr.addQuery('script_source', first.artefact);
            gr.addQuery('sys_updated_on', '>=', ctx.start);
            gr.setLimit(this.ROW_CAP);
            gr.query();
            var rows = 0;
            var sumAvg = 0;
            var maxAvg = 0;
            var hits = 0;
            var lastId = '';
            while (gr.next()) {
                rows++;
                var avg = this._num(gr.getValue('average'));
                sumAvg += avg;
                if (avg > maxAvg) maxAvg = avg;
                hits += this._int(gr.getValue('count'));
                lastId = gr.getUniqueValue();
            }
            if (rows === 0) continue;
            matches += rows;
            for (var k = 0; k < list.length; k++) {
                ctx.evidence.push({
                    adapter: 'slow_scripts',
                    node: list[k].id,
                    source_table: 'sys_script_pattern',
                    source_record: rows === 1 ? lastId : '',
                    confidence: 'exact',
                    avg_ms: this._round2(sumAvg / rows),
                    max_ms: this._round2(maxAvg),
                    hit_count: hits,
                });
            }
        }
        return { matches: matches };
    },

    /** b) App Log: warning / error / fatal entries written by an analysed artefact. */
    _appLog: function (ctx) {
        var matches = 0;
        var keys = ctx.graph.artefactKeys;
        for (var i = 0; i < keys.length; i++) {
            var list = ctx.graph.byArtefact[keys[i]];
            var first = list[0];
            var count = 0;
            if (ctx.elevated) {
                var ga = new GlideAggregate('syslog_app_scope');
                ga.addQuery('script_artifact_table', first.table);
                ga.addQuery('script_artifact', first.artefact);
                ga.addQuery('level', 'IN', this.WARN_LEVELS);
                ga.addQuery('sys_created_on', '>=', ctx.start);
                ga.addAggregate('COUNT');
                ga.query();
                count = ga.next() ? this._int(ga.getAggregate('COUNT')) : 0;
            } else {
                var gr = new GlideRecordSecure('syslog_app_scope');
                gr.addQuery('script_artifact_table', first.table);
                gr.addQuery('script_artifact', first.artefact);
                gr.addQuery('level', 'IN', this.WARN_LEVELS);
                gr.addQuery('sys_created_on', '>=', ctx.start);
                gr.setLimit(this.ROW_CAP);
                gr.query();
                while (gr.next()) count++;
            }
            if (count <= 0) continue;
            matches += count;
            for (var k = 0; k < list.length; k++) {
                ctx.evidence.push({
                    adapter: 'app_log',
                    node: list[k].id,
                    source_table: 'syslog_app_scope',
                    confidence: 'exact',
                    error_count: count,
                });
            }
        }
        return { matches: matches };
    },

    /**
     * c) Slow Queries per trigger point: stack trace mentions the trigger's artefact (name or sys_id)
     * AND the SQL mentions the target table -> strong; table only -> likely.
     */
    _slowQueries: function (ctx) {
        var matches = 0;
        var cache = {};
        var trigs = ctx.graph.triggers;
        for (var i = 0; i < trigs.length; i++) {
            var t = trigs[i];
            var key = t.nodeName + '|' + t.nodeArtefact + '|' + t.table;
            if (!cache.hasOwnProperty(key)) {
                var m = null;
                if (t.nodeName || t.nodeArtefact) m = this._queryPatterns(ctx, t, true);
                if (!m || m.rows === 0) m = this._queryPatterns(ctx, t, false);
                if (m.rows > 0) matches += m.rows;
                cache[key] = m;
            }
            var res = cache[key];
            if (res.rows === 0) continue;
            ctx.evidence.push({
                adapter: 'slow_queries',
                trigger_point: t.id,
                source_table: 'sys_query_pattern',
                confidence: res.strong ? 'strong' : 'likely',
                avg_ms: this._round2(res.sumAvg / res.rows),
                max_ms: this._round2(res.maxAvg),
                hit_count: res.hits,
            });
        }
        return { matches: matches };
    },

    _queryPatterns: function (ctx, t, withStack) {
        var gr = this._reader('sys_query_pattern', ctx);
        gr.addQuery('sys_updated_on', '>=', ctx.start);
        if (withStack) {
            var sq = gr.addQuery('stack_trace', 'CONTAINS', t.nodeName || t.nodeArtefact);
            if (t.nodeName && t.nodeArtefact) sq.addOrCondition('stack_trace', 'CONTAINS', t.nodeArtefact);
        }
        var tq = gr.addQuery('executable_sql', 'CONTAINS', t.table);
        tq.addOrCondition('example', 'CONTAINS', t.table);
        gr.setLimit(this.ROW_CAP);
        gr.query();
        var res = { rows: 0, sumAvg: 0, maxAvg: 0, hits: 0, strong: !!withStack };
        while (gr.next()) {
            res.rows++;
            var avg = this._num(gr.getValue('average'));
            res.sumAvg += avg;
            if (avg > res.maxAvg) res.maxAvg = avg;
            res.hits += this._int(gr.getValue('count'));
        }
        return res;
    },

    /** Global bridge for syslog_transaction aggregates (admin-created, not shipped with the app). */
    TXN_BRIDGE: 'global.CGHPTxnMetrics',
    TXN_BRIDGE_SCOPE: 'global',
    TXN_BRIDGE_CLASS: 'CGHPTxnMetrics',

    /**
     * d) Transactions on the trigger point's target table, read through the Global bridge
     * global.CGHPTxnMetrics (aggregates only: no rows, URLs or samples are ever returned or stored).
     * The bridge reads with system rights, so it is only called in elevated mode. One call per distinct
     * target table; a refusal on any table skips the whole source (no partial evidence).
     */
    _transactions: function (ctx) {
        if (!ctx.elevated) return { skip: 'no read access (elevated log metrics are off)' };
        var bridge = this._txnBridge();
        if (!bridge) return { skip: 'bridge ' + this.TXN_BRIDGE + ' is not installed' };
        var matches = 0;
        var cache = {};
        var pending = [];
        var trigs = ctx.graph.triggers;
        for (var i = 0; i < trigs.length; i++) {
            var t = trigs[i];
            if (!cache.hasOwnProperty(t.table)) {
                var m = { hits: 0 };
                // the bridge only accepts /^[a-z0-9_]{1,80}$/ table names
                if (/^[a-z0-9_]{1,80}$/.test(t.table)) {
                    var res = bridge.getMetrics(t.table, ctx.days);
                    if (!res || res.ok !== true) {
                        return { skip: 'bridge refused: ' + String((res && res.reason) || 'no result') };
                    }
                    m = {
                        hits: this._int(res.hits),
                        avg_ms: this._round2(this._num(res.avg_ms)),
                        max_ms: this._round2(this._num(res.max_ms)),
                        br_time_ms: this._round2(this._num(res.br_time_ms)),
                        br_count: Math.round(this._num(res.br_count)),
                        sql_time_ms: this._round2(this._num(res.sql_time_ms)),
                    };
                }
                cache[t.table] = m;
                if (m.hits > 0) matches += m.hits;
            }
            var c = cache[t.table];
            if (c.hits <= 0) continue;
            pending.push({
                adapter: 'transactions',
                trigger_point: t.id,
                source_table: 'syslog_transaction',
                confidence: 'likely',
                avg_ms: c.avg_ms,
                max_ms: c.max_ms,
                hit_count: c.hits,
                br_time_ms: c.br_time_ms,
                br_count: c.br_count,
                sql_time_ms: c.sql_time_ms,
            });
        }
        for (var p = 0; p < pending.length; p++) ctx.evidence.push(pending[p]);
        return { matches: matches };
    },

    /** Bridge instance, or null when global.CGHPTxnMetrics is missing or cannot be instantiated. */
    _txnBridge: function () {
        try {
            // Dynamic lookup of global.CGHPTxnMetrics: the bridge is not part of this app, so the SDK build must
            // not see a static reference to the Global namespace (it rejects it as an unknown dependency).
            var root = (function () {
                return this;
            })();
            var ns = root ? root[this.TXN_BRIDGE_SCOPE] : undefined;
            var Bridge = ns ? ns[this.TXN_BRIDGE_CLASS] : undefined;
            if (typeof Bridge === 'undefined' || Bridge === null) return null;
            return new Bridge();
        } catch (e) {
            try {
                gs.error('Code Graph Health Scan log correlation: bridge ' + this.TXN_BRIDGE + ' unavailable: ' + String(e));
            } catch (ignoreLog) {
                // never break the flow
            }
            return null;
        }
    },

    /** e) Outbound HTTP of the request's application, attached to each external node. */
    _outboundHttp: function (ctx) {
        var ext = ctx.graph.externals;
        if (!ext.length) return { matches: 0 };
        if (!ctx.appId) return { skip: 'the request has no application' };
        // app_scope is a string column: compare with the scope sys_id and the scope name
        var scopes = [ctx.appId];
        var sc = new GlideRecord('sys_scope');
        if (sc.get(ctx.appId) && sc.getValue('scope')) scopes.push(String(sc.getValue('scope')));
        var m = ctx.elevated ? this._httpAggregate(ctx, scopes) : this._httpRows(ctx, scopes);
        if (m.hits <= 0) return { matches: 0 };
        for (var i = 0; i < ext.length; i++) {
            ctx.evidence.push({
                adapter: 'outbound_http',
                node: ext[i].id,
                source_table: 'sys_outbound_http_log',
                confidence: 'likely',
                avg_ms: m.avg_ms,
                max_ms: m.max_ms,
                hit_count: m.hits,
                error_count: m.errors,
            });
        }
        return { matches: m.hits };
    },

    _httpAggregate: function (ctx, scopes) {
        var ga = new GlideAggregate('sys_outbound_http_log');
        ga.addQuery('app_scope', 'IN', scopes.join(','));
        ga.addQuery('sys_created_on', '>=', ctx.start);
        ga.addAggregate('COUNT');
        ga.addAggregate('AVG', 'response_time');
        ga.addAggregate('MAX', 'response_time');
        ga.setGroup(false);
        ga.query();
        if (!ga.next()) return { hits: 0 };
        var res = {
            hits: this._int(ga.getAggregate('COUNT')),
            avg_ms: this._round2(this._num(ga.getAggregate('AVG', 'response_time'))),
            max_ms: this._round2(this._num(ga.getAggregate('MAX', 'response_time'))),
            errors: 0,
        };
        if (res.hits > 0) {
            var er = new GlideAggregate('sys_outbound_http_log');
            er.addQuery('app_scope', 'IN', scopes.join(','));
            er.addQuery('sys_created_on', '>=', ctx.start);
            var q = er.addQuery('response_status', '>=', 400);
            q.addOrCondition('response_status', 'ISEMPTY', '');
            er.addAggregate('COUNT');
            er.setGroup(false);
            er.query();
            res.errors = er.next() ? this._int(er.getAggregate('COUNT')) : 0;
        }
        return res;
    },

    _httpRows: function (ctx, scopes) {
        var gr = new GlideRecordSecure('sys_outbound_http_log');
        gr.addQuery('app_scope', 'IN', scopes.join(','));
        gr.addQuery('sys_created_on', '>=', ctx.start);
        gr.setLimit(this.TXN_ROW_CAP);
        gr.query();
        var n = 0;
        var rt = 0;
        var max = 0;
        var errors = 0;
        while (gr.next()) {
            n++;
            var r = this._num(gr.getValue('response_time'));
            rt += r;
            if (r > max) max = r;
            var st = gr.getValue('response_status');
            if (st === null || st === undefined || String(st) === '' || this._int(st) >= 400) errors++;
        }
        if (n === 0) return { hits: 0 };
        return { hits: n, avg_ms: this._round2(rt / n), max_ms: this._round2(max), errors: errors };
    },

    /* ================================================================ results */

    _insertEvidence: function (ctx, ev) {
        var gr = new GlideRecord(this.T.EVIDENCE);
        gr.initialize();
        gr.setValue('run', ctx.runId);
        var fields = [
            'node',
            'trigger_point',
            'source_table',
            'source_record',
            'confidence',
            'avg_ms',
            'max_ms',
            'hit_count',
            'br_time_ms',
            'br_count',
            'sql_time_ms',
            'error_count',
        ];
        for (var i = 0; i < fields.length; i++) {
            var v = ev[fields[i]];
            if (v === null || v === undefined || v === '') continue;
            gr.setValue(fields[i], v);
        }
        gr.setValue('window_start', ctx.start);
        gr.setValue('window_end', ctx.end);
        return gr.insert() || '';
    },

    _qualifies: function (ev) {
        return this.CONFIRMING.indexOf(ev.confidence) !== -1 && ((ev.hit_count || 0) > 0 || (ev.error_count || 0) > 0);
    },

    /** Step 8: confirmed when qualifying evidence exists on the node, its trigger point, or (node findings) any trigger point of the node. */
    _updateFindingStatus: function (ctx) {
        var nodeEv = {};
        var trigEv = {};
        var nodeTrigEv = {};
        var trigNode = {};
        var i;
        for (i = 0; i < ctx.graph.triggers.length; i++) trigNode[ctx.graph.triggers[i].id] = ctx.graph.triggers[i].node;
        for (i = 0; i < ctx.evidence.length; i++) {
            var ev = ctx.evidence[i];
            if (!this._qualifies(ev)) continue;
            if (ev.node) nodeEv[ev.node] = true;
            if (ev.trigger_point) {
                trigEv[ev.trigger_point] = true;
                if (trigNode[ev.trigger_point]) nodeTrigEv[trigNode[ev.trigger_point]] = true;
            }
        }
        var confirmed = [];
        var total = 0;
        var f = new GlideRecord(this.T.FINDING);
        f.addQuery('run', ctx.runId);
        f.query();
        while (f.next()) {
            total++;
            var node = String(f.getValue('node') || '');
            var tp = String(f.getValue('trigger_point') || '');
            if ((node && nodeEv[node]) || (tp && trigEv[tp]) || (!tp && node && nodeTrigEv[node])) {
                confirmed.push(f.getUniqueValue());
            }
        }
        for (var c = 0; c < confirmed.length; c += this.IN_CHUNK) {
            var u = new GlideRecord(this.T.FINDING);
            u.addQuery('run', ctx.runId);
            u.addQuery('sys_id', 'IN', confirmed.slice(c, c + this.IN_CHUNK).join(','));
            u.setValue('runtime_status', 'confirmed');
            u.updateMultiple();
        }
        return { confirmed: confirmed.length, notObserved: total - confirmed.length };
    },

    /** Step 9: slow at runtime (Slow Scripts avg >= RUNTIME_ONLY_MIN_AVG_MS) but no static finding on the node. */
    _addRuntimeOnly: function (ctx) {
        var rule = this._runtimeRule();
        if (rule && !rule.active) return 0;
        var withFindings = {};
        var f = new GlideRecord(this.T.FINDING);
        f.addQuery('run', ctx.runId);
        f.addNotNullQuery('node');
        f.query();
        while (f.next()) withFindings[String(f.getValue('node'))] = true;

        var added = 0;
        var done = {};
        for (var i = 0; i < ctx.evidence.length; i++) {
            var ev = ctx.evidence[i];
            if (ev.adapter !== 'slow_scripts' || !ev.node || done[ev.node] || withFindings[ev.node]) continue;
            if ((ev.avg_ms || 0) < this.RUNTIME_ONLY_MIN_AVG_MS) continue;
            var node = ctx.graph.nodeIds[ev.node];
            if (!node) continue;
            done[ev.node] = true;
            var gr = new GlideRecord(this.T.FINDING);
            gr.initialize();
            gr.setValue('run', ctx.runId);
            gr.setValue('node', ev.node);
            if (rule) gr.setValue('rule', rule.sys_id);
            gr.setValue('severity', (rule && rule.default_severity) || 'medium');
            gr.setValue(
                'problem',
                'This code is slow at runtime (avg ' + Math.round(ev.avg_ms) + ' ms over ' + (ev.hit_count || 0) +
                    ' executions) but no static rule explains it.'
            );
            gr.setValue('impact', 'Measured by the platform (Slow Scripts) in the last ' + ctx.days + ' days.');
            gr.setValue(
                'improvement',
                (rule && rule.improvement_template) || 'Check data volume, missing indexes or the Business Rules it triggers.'
            );
            gr.setValue('confidence', 'likely');
            gr.setValue('runtime_status', 'runtime_only');
            gr.setValue('finding_key', (this.RUNTIME_ONLY_RULE + '|' + node.artefact + '|' + node.fn).substring(0, 200));
            if (gr.insert()) added++;
        }
        return added;
    },

    _runtimeRule: function () {
        var gr = new GlideRecord(this.T.RULE);
        gr.addQuery('rule_id', this.RUNTIME_ONLY_RULE);
        gr.setLimit(1);
        gr.query();
        if (!gr.next()) return null;
        return {
            sys_id: gr.getUniqueValue(),
            active: gr.getValue('active') === '1' || gr.getValue('active') === 'true',
            default_severity: gr.getValue('default_severity') || '',
            improvement_template: gr.getValue('improvement_template') || '',
        };
    },

    _severityCounts: function (runId) {
        var out = { high: 0, medium: 0, low: 0, info: 0 };
        var ga = new GlideAggregate(this.T.FINDING);
        ga.addQuery('run', runId);
        ga.addAggregate('COUNT');
        ga.groupBy('severity');
        ga.query();
        while (ga.next()) {
            var sv = ga.getValue('severity') || 'info';
            out[sv] = (out[sv] || 0) + this._int(ga.getAggregate('COUNT'));
        }
        return out;
    },

    /* ================================================================ helpers */

    /** Elevated: plain GlideRecord (system rights). Otherwise GlideRecordSecure (ACL-aware). */
    _reader: function (table, ctx) {
        return ctx.elevated ? new GlideRecord(table) : new GlideRecordSecure(table);
    },

    _tableExists: function (table) {
        try {
            return new GlideRecord(table).isValid();
        } catch (e) {
            return false;
        }
    },

    _canRead: function (table) {
        try {
            return !!new GlideRecordSecure(table).canRead();
        } catch (e) {
            return false;
        }
    },

    _num: function (v) {
        var n = parseFloat(v);
        return isNaN(n) ? 0 : n;
    },

    _int: function (v) {
        var n = parseInt(v, 10);
        return isNaN(n) ? 0 : n;
    },

    _round2: function (n) {
        return Math.round((n || 0) * 100) / 100;
    },

    _env: function (ok, message, data) {
        return { ok: !!ok, message: message || '', data: data || {} };
    },

    type: 'CGHPLogCorrelator',
};
