var CGHPGraphService = Class.create();
CGHPGraphService.prototype = {
    initialize: function () {
        this.engine = new CGHPEngine();
    },

    T: {
        request: 'x_snc_code_graph_h_request',
        entry_point: 'x_snc_code_graph_h_entry_point',
        run: 'x_snc_code_graph_h_run',
        node: 'x_snc_code_graph_h_node',
        jump: 'x_snc_code_graph_h_jump',
        trigger: 'x_snc_code_graph_h_trigger',
        trig_br: 'x_snc_code_graph_h_trig_br',
        finding: 'x_snc_code_graph_h_finding',
        evidence: 'x_snc_code_graph_h_evidence',
        report: 'x_snc_code_graph_h_report',
        decision: 'x_snc_code_graph_h_decision',
    },

    MSG_NOT_FOUND: 'Request not found.',
    MSG_RUN_MISMATCH: 'This analysis run does not belong to the request.',
    MSG_ERROR: 'Something went wrong. Details were logged.',

    CAPS: {
        nodes: 200,
        edges: 400,
        triggers: 200,
        findings: 200,
        brs_per_trigger: 25,
        findings_scored: 5000,
        evidence: 2000,
        paths: 2000,
        dfs_steps: 50000,
    },

    SEVERITY_WEIGHT: { high: 5, medium: 2, low: 1, info: 0 },
    SEVERITY_RANK: { high: 4, medium: 3, low: 2, info: 1 },

    TYPE_LABELS: {
        business_rule: 'Business Rule',
        script_include: 'Script Include',
        ui_action: 'UI Action',
        script_action: 'Script Action',
        scheduled_job: 'Scheduled Job',
        client_script: 'Client Script',
        external: 'External',
        unknown: 'Unknown',
    },

    /** node_type -> viewer kind */
    LEAF_TYPES: { boundary: true, unresolved: true, external: true, no_access: true },

    /**
     * Read-only graph data for the interactive diagram viewer. Runs as the calling user:
     * the request must be visible through GlideRecordSecure, the run must belong to it;
     * only then are engine-owned child records read with plain GlideRecord.
     * Never throws.
     * @param {string} requestSysId
     * @param {string} [runSysId] defaults to request.latest_run
     * @returns {{ok: boolean, message: string, data: Object}}
     */
    getGraph: function (requestSysId, runSysId) {
        try {
            var reqId = this._str(requestSysId);
            if (!reqId) return this._env(false, this.MSG_NOT_FOUND, { reason: 'not_found' });
            var req = new GlideRecordSecure(this.T.request);
            if (!req.get(reqId)) return this._env(false, this.MSG_NOT_FOUND, { reason: 'not_found' });
            reqId = req.getUniqueValue();

            var runId = this._str(runSysId) || this._str(req.getValue('latest_run'));
            var request = this._requestData(req);
            if (!runId) {
                return this._env(true, 'No analysis run yet.', this._emptyGraph(request));
            }
            var run = new GlideRecord(this.T.run);
            if (!run.get(runId) || String(run.getValue('request') || '') !== reqId) {
                return this._env(false, this.MSG_RUN_MISMATCH, { reason: 'run_mismatch' });
            }
            runId = run.getUniqueValue();
            return this._env(true, 'Graph loaded.', this._build(req, request, run));
        } catch (e) {
            try {
                gs.error('Code Graph Health Scan graph service getGraph failed: ' + String(e));
            } catch (ignore) {}
            return this._env(false, this.MSG_ERROR, { reason: 'error' });
        }
    },

    // ------------------------------------------------------------------ builders

    _build: function (req, request, run) {
        var runId = run.getUniqueValue();
        var data = this._emptyGraph(request);
        data.run = this._runData(run, req);
        var report = this._latestReport(runId);
        data.report = report ? report.info : null;

        var g = this._loadNodes(runId, req);
        if (g.nodes.length === 0 && report && report.snapshot) {
            this._fromSnapshot(data, report.snapshot);
            return data;
        }

        data.nodes = g.nodes;
        data.artefacts = g.artefacts;
        data.capped.nodes = g.capped;

        var edges = this._loadEdges(runId, g.byNodeSysId);
        data.edges = edges.list;
        data.capped.edges = edges.capped;
        this._markUserAdded(data.nodes, data.edges);

        var trig = this._loadTriggers(runId, g.byNodeSysId);
        data.triggers = trig.list;

        var fnd = this._loadFindings(runId, g.byNodeSysId, trig.bySysId, trig.allBySysId, this._str(req.getValue('assignment_group')));
        data.findings = fnd.list;
        data.capped.findings = fnd.capped;

        this._applyRuntime(runId, g, trig, fnd);

        var stats = data.stats;
        stats.artefacts = g.artefacts.length;
        stats.functions = g.functions;
        stats.jumps = edges.total;
        stats.trigger_points = trig.total;
        stats.triggered_brs = trig.brTotal;
        stats.findings = fnd.bySeverity;
        stats.confirmed = fnd.confirmed;

        var scores = {};
        for (var i = 0; i < g.nodes.length; i++) scores[g.nodes[i].id] = fnd.nodeScores[g.nodes[i].node_sys_id] || 0;
        var hot = this._hotPath(g.nodes, data.edges, scores);
        data.hot_path = hot.hot_path;
        data.hot_nodes = hot.hot_nodes;
        data.hot_score = hot.best_score;
        data.paths_evaluated = hot.paths;
        data.capped.paths = hot.capped;
        return data;
    },

    _emptyGraph: function (request) {
        return {
            request: request,
            run: null,
            report: null,
            stats: {
                artefacts: 0,
                functions: 0,
                jumps: 0,
                trigger_points: 0,
                triggered_brs: 0,
                findings: { high: 0, medium: 0, low: 0, info: 0 },
                confirmed: 0,
            },
            artefacts: [],
            nodes: [],
            edges: [],
            triggers: [],
            findings: [],
            hot_path: [],
            hot_nodes: [],
            hot_score: 0,
            paths_evaluated: 0,
            capped: { nodes: false, edges: false, findings: false, paths: false },
            source: 'run',
        };
    },

    _requestData: function (req) {
        var appId = this._str(req.getValue('application'));
        return {
            sys_id: req.getUniqueValue(),
            number: this._str(req.getValue('number')),
            short_description: this._str(req.getValue('short_description')),
            application: this._scopeName(appId),
            application_sys_id: appId,
            artefact_type: this._str(req.getValue('artefact_type')),
            artefact_name: this._requestArtefactName(req),
            analysis_status: this._str(req.getValue('analysis_status')),
            mode: this._str(req.getValue('mode')),
        };
    },

    _requestArtefactName: function (req) {
        var dv = '';
        try {
            dv = this._str(req.getDisplayValue('artefact'));
        } catch (ignore) {}
        return dv.substring(0, 200);
    },

    _runData: function (run, req) {
        return {
            sys_id: run.getUniqueValue(),
            run_number: this._int(run.getValue('run_number')),
            status: this._str(run.getValue('status')),
            truncated_reason: this._str(run.getValue('truncated_reason')),
            started_at: this._str(run.getValue('started_at')),
            ended_at: this._str(run.getValue('ended_at')),
            node_count: this._int(run.getValue('node_count')),
            jump_count: this._int(run.getValue('jump_count')),
            trigger_count: this._int(run.getValue('trigger_count')),
            log_window_days: this._int(req.getValue('log_window_days')),
        };
    },

    /** Latest frozen report of the run (engine-owned; run already proven to belong to a visible request). */
    _latestReport: function (runId) {
        var rp = new GlideRecord(this.T.report);
        rp.addQuery('run', runId);
        rp.addQuery('status', 'frozen');
        rp.orderByDesc('version');
        rp.setLimit(1);
        rp.query();
        if (!rp.next()) return null;
        var id = rp.getUniqueValue();
        var snapshot = null;
        var raw = rp.getValue('graph_snapshot');
        if (raw) {
            try {
                snapshot = JSON.parse(String(raw));
            } catch (ignore) {
                snapshot = null;
            }
        }
        return {
            info: {
                sys_id: id,
                version: this._int(rp.getValue('version')),
                link: '/' + this.T.report + '.do?sys_id=' + id,
            },
            snapshot: snapshot,
        };
    },

    _entryPoints: function (req) {
        var list = [];
        var ep = new GlideRecord(this.T.entry_point);
        ep.addQuery('request', req.getUniqueValue());
        ep.setLimit(100);
        ep.query();
        while (ep.next()) {
            list.push({
                field: this._str(ep.getValue('field_name')),
                fn: this._str(ep.getValue('function_name')) || '__body__',
            });
        }
        return list;
    },

    _loadNodes: function (runId, req) {
        var reqArtefact = this._str(req.getValue('artefact'));
        var appId = this._str(req.getValue('application'));
        var eps = this._entryPoints(req);
        var nodes = [];
        var byNodeSysId = {};
        var artefacts = [];
        var artIndex = {};
        var scopeIds = {};
        var functions = 0;
        var capped = false;

        var nd = new GlideRecord(this.T.node);
        nd.addQuery('run', runId);
        nd.orderBy('depth');
        nd.orderBy('sys_created_on');
        nd.setLimit(this.CAPS.nodes + 1);
        nd.query();
        while (nd.next()) {
            if (nodes.length >= this.CAPS.nodes) {
                capped = true;
                break;
            }
            var sysId = nd.getUniqueValue();
            var type = this._str(nd.getValue('node_type'));
            var table = this._str(nd.getValue('artefact_table'));
            var artSysId = this._str(nd.getValue('artefact'));
            var fn = this._str(nd.getValue('function_name'));
            var field = this._str(nd.getValue('field_name'));
            var scope = this._str(nd.getValue('scope'));
            var name = this._safeName(type, nd.getValue('artefact_name'));
            var kind = this._kind(type, fn);
            if (type === 'analysed' && fn) functions++;

            var artefactId = null;
            if (!this.LEAF_TYPES[type] && (artSysId || name)) {
                var key = table + '|' + (artSysId || name);
                var art = artIndex[key];
                if (!art) {
                    var typeKey = this._artefactType(table, type);
                    art = {
                        id: 'a' + artefacts.length,
                        table: table,
                        sys_id: artSysId,
                        name: name,
                        type: typeKey,
                        type_label: this.TYPE_LABELS[typeKey] || typeKey,
                        scope_name: '',
                        scope_sys_id: scope,
                        in_scope: !appId || scope === appId,
                    };
                    artIndex[key] = art;
                    artefacts.push(art);
                    if (scope) scopeIds[scope] = true;
                }
                artefactId = art.id;
            }

            var label;
            if (fn) label = fn === '__body__' ? 'body' : fn;
            else if (field) label = field;
            else label = name;
            if (type === 'unresolved' && label !== name && !this.engine._isIdent(label)) label = 'dynamic call';

            var entry = false;
            if (artSysId && artSysId === reqArtefact && (type === 'analysed' || type === 'reused')) {
                for (var e = 0; e < eps.length; e++) {
                    if (eps[e].field === field && eps[e].fn === (fn || '__body__')) {
                        entry = true;
                        break;
                    }
                }
            }
            var depth = this._int(nd.getValue('depth'));
            var n = {
                id: 'n' + nodes.length,
                node_sys_id: sysId,
                artefact_id: artefactId,
                kind: kind,
                node_type: type,
                label: label.substring(0, 200),
                artefact_name: name,
                artefact_table: table,
                field_name: field,
                line_start: this._int(nd.getValue('line_start')),
                line_end: this._int(nd.getValue('line_end')),
                depth: depth,
                entry: entry,
                worst_severity: this._str(nd.getValue('worst_severity')) || null,
                findings_count: 0,
                runtime: null,
                user_added: false,
            };
            nodes.push(n);
            byNodeSysId[sysId] = n;
        }

        // No entry point matched (e.g. legacy runs): depth-0 nodes of the request artefact are entries.
        var anyEntry = false;
        for (var i = 0; i < nodes.length; i++) if (nodes[i].entry) anyEntry = true;
        if (!anyEntry) {
            for (var k = 0; k < nodes.length; k++) {
                if (nodes[k].depth === 0 && !this.LEAF_TYPES[nodes[k].node_type]) nodes[k].entry = true;
            }
        }

        var names = this._scopeNames(scopeIds);
        for (var a = 0; a < artefacts.length; a++) {
            artefacts[a].scope_name = names[artefacts[a].scope_sys_id] || '';
            delete artefacts[a].scope_sys_id;
        }
        return { nodes: nodes, byNodeSysId: byNodeSysId, artefacts: artefacts, functions: functions, capped: capped };
    },

    _loadEdges: function (runId, byNodeSysId) {
        var list = [];
        var capped = false;
        var j = new GlideRecord(this.T.jump);
        j.addQuery('run', runId);
        j.orderBy('sequence');
        j.setLimit(this.CAPS.edges + 1);
        j.query();
        while (j.next()) {
            if (list.length >= this.CAPS.edges) {
                capped = true;
                break;
            }
            var from = byNodeSysId[this._str(j.getValue('from_node'))];
            var to = byNodeSysId[this._str(j.getValue('to_node'))];
            list.push({
                id: 'e' + list.length,
                from: from ? from.id : null,
                to: to ? to.id : null,
                kind: this._str(j.getValue('kind')),
                seq: this._int(j.getValue('sequence')),
                line: this._int(j.getValue('line')),
                link_type: this._str(j.getValue('link_type')),
                reachability: this._str(j.getValue('reachability')),
                status: this._str(j.getValue('status')),
                decision: this._str(j.getValue('decision')),
                code: this.engine._codeData(j.getValue('call_expression')),
            });
        }
        var total = list.length;
        if (capped) total = this._count(this.T.jump, 'run', runId);
        return { list: list, capped: capped, total: total };
    },

    _loadTriggers: function (runId, byNodeSysId) {
        var list = [];
        var bySysId = {};
        var allBySysId = {};
        var tp = new GlideRecord(this.T.trigger);
        tp.addQuery('run', runId);
        tp.orderBy('line');
        tp.setLimit(this.CAPS.findings_scored);
        tp.query();
        var total = 0;
        while (tp.next()) {
            total++;
            var sysId = tp.getUniqueValue();
            var sync = this._int(tp.getValue('sync_br_count'));
            var inLoop = tp.getValue('in_loop') === '1' || tp.getValue('in_loop') === 'true';
            allBySysId[sysId] = { in_loop: inLoop, sync_br_count: sync };
            if (list.length >= this.CAPS.triggers) continue;
            var node = byNodeSysId[this._str(tp.getValue('node'))];
            var t = {
                id: 't' + list.length,
                trigger_sys_id: sysId,
                node_id: node ? node.id : null,
                line: this._int(tp.getValue('line')),
                operation: this._str(tp.getValue('operation')),
                table: this._str(tp.getValue('target_table')),
                in_loop: inLoop,
                suppressed: tp.getValue('brs_suppressed') === '1' || tp.getValue('brs_suppressed') === 'true',
                sync_br_count: sync,
                async_br_count: this._int(tp.getValue('async_br_count')),
                hidden_note: false,
                brs: [],
                more_brs: 0,
                br_total: 0,
                runtime: null,
            };
            list.push(t);
            bySysId[sysId] = t;
        }

        var brTotal = 0;
        var br = new GlideRecord(this.T.trig_br);
        br.addQuery('trigger_point.run', runId);
        br.orderBy('br_order');
        br.query();
        while (br.next()) {
            brTotal++;
            var owner = bySysId[this._str(br.getValue('trigger_point'))];
            if (!owner) continue;
            owner.br_total++;
            if (owner.brs.length >= this.CAPS.brs_per_trigger) {
                owner.more_brs++;
                continue;
            }
            owner.brs.push({
                name: this._str(br.business_rule.name ? br.business_rule.name.toString() : '').substring(0, 200),
                when: this._str(br.getValue('when_run')),
                order: this._int(br.getValue('br_order')),
                likelihood: this._str(br.getValue('likelihood')),
                business_rule_sys_id: this._str(br.getValue('business_rule')),
            });
        }
        // Hidden note: the run counted more BRs than were recorded (not visible to the analysing user).
        for (var i = 0; i < list.length; i++) {
            var tr = list[i];
            tr.hidden_note = !tr.suppressed && tr.sync_br_count + tr.async_br_count > tr.br_total;
            delete tr.br_total;
        }
        return { list: list, bySysId: bySysId, allBySysId: allBySysId, total: total, brTotal: brTotal };
    },

    _loadFindings: function (runId, byNodeSysId, trigBySysId, trigAll, team) {
        var raw = [];
        var keys = {};
        var f = new GlideRecord(this.T.finding);
        f.addQuery('run', runId);
        f.orderBy('line');
        f.setLimit(this.CAPS.findings_scored);
        f.query();
        while (f.next()) {
            var key = this._str(f.getValue('finding_key'));
            if (key) keys[key] = true;
            raw.push({
                sys_id: f.getUniqueValue(),
                node: this._str(f.getValue('node')),
                trigger: this._str(f.getValue('trigger_point')),
                rule_id: this._str(f.rule.rule_id ? f.rule.rule_id.toString() : ''),
                rule_name: this._str(f.rule.name ? f.rule.name.toString() : ''),
                severity: this._str(f.getValue('severity')),
                line: this._int(f.getValue('line')),
                problem: this._str(f.getValue('problem')),
                impact: this._str(f.getValue('impact')),
                improvement: this._str(f.getValue('improvement')),
                runtime_status: this._str(f.getValue('runtime_status')),
                snippet: f.getValue('snippet'),
                key: key,
                decision: this._str(f.getValue('decision')),
            });
        }
        var ignored = this._ignoredKeys(keys, team);

        var bySeverity = { high: 0, medium: 0, low: 0, info: 0 };
        var confirmed = 0;
        var nodeScores = {};
        for (var i = 0; i < raw.length; i++) {
            var r = raw[i];
            if (bySeverity.hasOwnProperty(r.severity)) bySeverity[r.severity]++;
            if (r.runtime_status === 'confirmed') confirmed++;
            var node = byNodeSysId[r.node];
            if (node) {
                node.findings_count++;
                if (!node.worst_severity || (this.SEVERITY_RANK[r.severity] || 0) > (this.SEVERITY_RANK[node.worst_severity] || 0)) {
                    node.worst_severity = r.severity || node.worst_severity;
                }
                node._rt = this._betterRuntime(node._rt, r.runtime_status);
            }
            r.score = this._findingScore(r, trigAll[r.trigger], ignored[r.key] === true);
            if (r.node) nodeScores[r.node] = (nodeScores[r.node] || 0) + r.score;
        }

        var self = this;
        raw.sort(function (a, b) {
            var d = (self.SEVERITY_RANK[b.severity] || 0) - (self.SEVERITY_RANK[a.severity] || 0);
            return d !== 0 ? d : a.line - b.line;
        });
        var list = [];
        for (var k = 0; k < raw.length && list.length < this.CAPS.findings; k++) {
            var x = raw[k];
            var n = byNodeSysId[x.node];
            var t = trigBySysId[x.trigger];
            list.push({
                id: 'f' + list.length,
                finding_sys_id: x.sys_id,
                node_id: n ? n.id : null,
                trigger_id: t ? t.id : null,
                rule_id: x.rule_id,
                rule_name: x.rule_name,
                severity: x.severity,
                line: x.line,
                problem: x.problem,
                impact: x.impact,
                improvement: x.improvement,
                runtime_status: x.runtime_status || null,
                ignored: ignored[x.key] === true,
                score: x.score,
                code: this.engine._codeData(x.snippet),
            });
        }
        return {
            list: list,
            capped: raw.length > this.CAPS.findings,
            bySeverity: bySeverity,
            confirmed: confirmed,
            nodeScores: nodeScores,
        };
    },

    /**
     * Design Part 6.5 finding score: severity weight (high 5, medium 2, low 1, info 0), x2 when runtime
     * confirmed, +2 when runtime_only, + sync BR count when its trigger is in a loop with >= 1 sync BR,
     * x0 when an active team decision 'ignored' exists for its finding_key.
     */
    _findingScore: function (r, trig, ignored) {
        if (ignored) return 0;
        var s = this.SEVERITY_WEIGHT[r.severity] || 0;
        if (r.runtime_status === 'confirmed') s = s * 2;
        if (r.runtime_status === 'runtime_only') s = s + 2;
        if (trig && trig.in_loop && trig.sync_br_count >= 1) s = s + trig.sync_br_count;
        return s;
    },

    DECISION_SCAN_CAP: 5000,

    /**
     * finding_key -> true for active 'ignored' decisions (plain read: keys come from a proven run).
     * finding_key can contain commas (normalised snippet), so no IN query: the active ignored
     * decisions (of the request's team when given) are matched against the key set in script.
     * @param {Object} keys finding_key -> true
     * @param {string} [team] sys_user_group sys_id of the request; empty = no team filter
     */
    _ignoredKeys: function (keys, team) {
        var out = {};
        var any = false;
        for (var k in keys) {
            if (keys.hasOwnProperty(k)) {
                any = true;
                break;
            }
        }
        if (!any) return out;
        var d = new GlideRecord(this.T.decision);
        d.addQuery('active', true);
        d.addQuery('decision', 'ignored');
        var t = this._str(team);
        if (t) d.addQuery('team', t);
        d.setLimit(this.DECISION_SCAN_CAP);
        d.query();
        while (d.next()) {
            var key = this._str(d.getValue('finding_key'));
            if (key && keys.hasOwnProperty(key)) out[key] = true;
        }
        return out;
    },

    _betterRuntime: function (current, next) {
        var rank = { confirmed: 3, runtime_only: 2, not_observed: 1 };
        if (!next || !rank[next]) return current || null;
        if (!current || rank[next] > rank[current]) return next;
        return current;
    },

    /** Aggregates runtime evidence per node / trigger (numbers only; masked samples are never read). */
    _applyRuntime: function (runId, g, trig, fnd) {
        var byNode = {};
        var byTrig = {};
        var ev = new GlideRecord(this.T.evidence);
        ev.addQuery('run', runId);
        ev.setLimit(this.CAPS.evidence);
        ev.query();
        while (ev.next()) {
            var m = {
                avg: parseFloat(ev.getValue('avg_ms')),
                hits: this._int(ev.getValue('hit_count')),
                errors: this._int(ev.getValue('error_count')),
            };
            var nId = this._str(ev.getValue('node'));
            var tId = this._str(ev.getValue('trigger_point'));
            if (tId) this._addEvidence(byTrig, tId, m);
            else if (nId) this._addEvidence(byNode, nId, m);
        }
        for (var i = 0; i < g.nodes.length; i++) {
            var n = g.nodes[i];
            var agg = byNode[n.node_sys_id];
            var status = n._rt || null;
            delete n._rt;
            if (agg || status) n.runtime = this._runtimeOut(agg, status);
        }
        for (var k = 0; k < trig.list.length; k++) {
            var t = trig.list[k];
            var a = byTrig[t.trigger_sys_id];
            if (a) t.runtime = this._runtimeOut(a, null);
        }
    },

    _addEvidence: function (map, id, m) {
        var a = map[id];
        if (!a) a = map[id] = { sum: 0, weight: 0, plain: 0, plainCount: 0, hits: 0, errors: 0 };
        if (!isNaN(m.avg)) {
            if (m.hits > 0) {
                a.sum += m.avg * m.hits;
                a.weight += m.hits;
            } else {
                a.plain += m.avg;
                a.plainCount++;
            }
        }
        a.hits += m.hits;
        a.errors += m.errors;
    },

    _runtimeOut: function (agg, status) {
        var avg = null;
        if (agg) {
            if (agg.weight > 0) avg = agg.sum / agg.weight;
            else if (agg.plainCount > 0) avg = agg.plain / agg.plainCount;
            if (avg !== null) avg = Math.round(avg * 100) / 100;
        }
        return {
            status: status || null,
            avg_ms: avg,
            hit_count: agg ? agg.hits : null,
            error_count: agg ? agg.errors : null,
        };
    },

    /**
     * Hot path: DFS from entry nodes over non-revisit edges to leaves (cycle-safe, max CAPS.paths paths).
     * Path score = sum of node scores along the path. hot_path = best path (empty when best score is 0);
     * hot_nodes = union of nodes on paths scoring >= 50% of the best.
     */
    _hotPath: function (nodes, edges, scores) {
        var out = {};
        var hasIn = {};
        var seen = {};
        for (var i = 0; i < edges.length; i++) {
            var e = edges[i];
            if (e.kind === 'revisit' || !e.from || !e.to || e.from === e.to) continue;
            var key = e.from + '>' + e.to;
            if (seen[key]) continue;
            seen[key] = true;
            if (!out[e.from]) out[e.from] = [];
            out[e.from].push(e.to);
            hasIn[e.to] = true;
        }
        var entries = [];
        for (var k = 0; k < nodes.length; k++) if (nodes[k].entry) entries.push(nodes[k].id);
        if (!entries.length) {
            for (var r = 0; r < nodes.length; r++) if (!hasIn[nodes[r].id]) entries.push(nodes[r].id);
        }

        var paths = [];
        var caps = this.CAPS;
        var state = { steps: 0, capped: false };
        var onPath = {};
        var path = [];
        var dfs = function (id, score) {
            if (paths.length >= caps.paths || state.steps >= caps.dfs_steps) {
                state.capped = true;
                return;
            }
            state.steps++;
            path.push(id);
            onPath[id] = true;
            score += scores[id] || 0;
            var next = out[id] || [];
            var extended = false;
            for (var x = 0; x < next.length; x++) {
                if (onPath[next[x]]) continue;
                extended = true;
                dfs(next[x], score);
                if (state.capped) break;
            }
            if (!extended && paths.length < caps.paths) paths.push({ nodes: path.slice(), score: score });
            path.pop();
            delete onPath[id];
        };
        for (var s = 0; s < entries.length && !state.capped; s++) dfs(entries[s], 0);

        var best = null;
        for (var p = 0; p < paths.length; p++) if (!best || paths[p].score > best.score) best = paths[p];
        var result = { hot_path: [], hot_nodes: [], best_score: 0, paths: paths.length, capped: state.capped };
        if (!best || best.score <= 0) return result;
        result.hot_path = best.nodes;
        result.best_score = best.score;
        var threshold = best.score * 0.5;
        var inHot = {};
        for (var q = 0; q < paths.length; q++) {
            if (paths[q].score < threshold) continue;
            for (var z = 0; z < paths[q].nodes.length; z++) inHot[paths[q].nodes[z]] = true;
        }
        for (var w = 0; w < nodes.length; w++) if (inHot[nodes[w].id]) result.hot_nodes.push(nodes[w].id);
        return result;
    },

    /** Fallback when the run has no node records: nodes / edges from the frozen report snapshot. */
    _fromSnapshot: function (data, snap) {
        data.source = 'report_snapshot';
        var sn = snap.nodes || [];
        var se = snap.edges || [];
        var idMap = {};
        var artIndex = {};
        var functions = 0;
        for (var i = 0; i < sn.length && data.nodes.length < this.CAPS.nodes; i++) {
            var s = sn[i] || {};
            var type = this._str(s.node_type);
            var fn = this._str(s['function']);
            var name = this._str(s.artefact).substring(0, 200);
            var artefactId = null;
            if (!this.LEAF_TYPES[type] && name) {
                var art = artIndex[name];
                if (!art) {
                    var typeKey = this._str(s.kind) || 'unknown';
                    art = {
                        id: 'a' + data.artefacts.length,
                        table: CGHPConstants.ARTEFACT_TABLES[typeKey] || '',
                        sys_id: '',
                        name: name,
                        type: typeKey,
                        type_label: this.TYPE_LABELS[typeKey] || typeKey,
                        scope_name: '',
                        in_scope: true,
                    };
                    artIndex[name] = art;
                    data.artefacts.push(art);
                }
                artefactId = art.id;
            }
            if (type === 'analysed' && fn) functions++;
            var id = 'n' + data.nodes.length;
            idMap[this._str(s.id)] = id;
            data.nodes.push({
                id: id,
                node_sys_id: null,
                artefact_id: artefactId,
                kind: this._kind(type, fn),
                node_type: type,
                label: (fn || this._str(s.label) || name).substring(0, 200),
                artefact_name: name,
                artefact_table: CGHPConstants.ARTEFACT_TABLES[this._str(s.kind)] || '',
                field_name: '',
                line_start: null,
                line_end: null,
                depth: null,
                entry: false,
                worst_severity: this._str(s.severity) || null,
                findings_count: 0,
                runtime: null,
                user_added: false,
            });
        }
        data.capped.nodes = sn.length > data.nodes.length;
        var hasIn = {};
        for (var k = 0; k < se.length && data.edges.length < this.CAPS.edges; k++) {
            var e = se[k] || {};
            var from = idMap[this._str(e.from)] || null;
            var to = idMap[this._str(e.to)] || null;
            if (to && e.kind !== 'revisit') hasIn[to] = true;
            data.edges.push({
                id: 'e' + data.edges.length,
                from: from,
                to: to,
                kind: this._str(e.kind),
                seq: this._int(e.seq),
                line: this._int(e.line),
                link_type: this._str(e.link_type),
                reachability: '',
                status: '',
                decision: '',
                code: '',
            });
        }
        data.capped.edges = se.length > data.edges.length;
        for (var r = 0; r < data.nodes.length; r++) {
            if (!hasIn[data.nodes[r].id] && !this.LEAF_TYPES[data.nodes[r].node_type]) data.nodes[r].entry = true;
        }
        var st = snap.stats || {};
        var sev = st.findings_by_severity || {};
        data.stats = {
            artefacts: data.artefacts.length,
            functions: this._int(st.functions) || functions,
            jumps: this._int(st.jumps) || data.edges.length,
            trigger_points: this._int(st.trigger_points),
            triggered_brs: this._int(st.triggered_brs),
            findings: {
                high: this._int(sev.high),
                medium: this._int(sev.medium),
                low: this._int(sev.low),
                info: this._int(sev.info),
            },
            confirmed: 0,
        };
        // No findings in a snapshot: node score falls back to the severity weight of worst_severity.
        var scores = {};
        for (var w = 0; w < data.nodes.length; w++) {
            scores[data.nodes[w].id] = this.SEVERITY_WEIGHT[data.nodes[w].worst_severity] || 0;
        }
        var hot = this._hotPath(data.nodes, data.edges, scores);
        data.hot_path = hot.hot_path;
        data.hot_nodes = hot.hot_nodes;
        data.hot_score = hot.best_score;
        data.paths_evaluated = hot.paths;
        data.capped.paths = hot.capped;
    },

    // ------------------------------------------------------------------ helpers

    /** R6: a node is user_added when any incoming edge was added (user_add) or asserted (user_asserted) by the user. */
    _markUserAdded: function (nodes, edges) {
        var marked = {};
        for (var i = 0; i < edges.length; i++) {
            var e = edges[i];
            if (!e.to) continue;
            if (e.decision === 'user_add' || e.decision === 'user_asserted' || e.reachability === 'user_asserted') {
                marked[e.to] = true;
            }
        }
        for (var k = 0; k < nodes.length; k++) nodes[k].user_added = marked[nodes[k].id] === true;
    },

    _kind: function (type, fn) {
        if (type === 'analysed') return fn ? 'function' : 'field';
        if (type === 'skipped_by_user') return 'skipped';
        if (type === 'boundary' || type === 'unresolved' || type === 'external' || type === 'no_access' || type === 'reused') {
            return type;
        }
        return fn ? 'function' : 'field';
    },

    _artefactType: function (table, nodeType) {
        var map = CGHPConstants.ARTEFACT_TABLES;
        for (var k in map) {
            if (map.hasOwnProperty(k) && map[k] === table) return k;
        }
        return nodeType === 'external' ? 'external' : 'unknown';
    },

    /** Dynamic call expressions never become names (R10). */
    _safeName: function (nodeType, name) {
        var n = this._str(name);
        if (nodeType === 'unresolved' && n.indexOf('(missing)') !== 0 && !this.engine._isIdent(n)) return 'dynamic call';
        return n.substring(0, 200);
    },

    /** sys_scope can be hidden from non-admins by ACLs: names are read with a plain GlideRecord. */
    _scopeName: function (id) {
        if (!id) return '';
        var s = new GlideRecord('sys_scope');
        return s.get(id) ? this._str(s.getValue('name')) : '';
    },

    _scopeNames: function (ids) {
        var out = {};
        var list = [];
        for (var k in ids) if (ids.hasOwnProperty(k)) list.push(k);
        if (!list.length) return out;
        var s = new GlideRecord('sys_scope');
        s.addQuery('sys_id', 'IN', list.join(','));
        s.query();
        while (s.next()) out[s.getUniqueValue()] = this._str(s.getValue('name'));
        return out;
    },

    _count: function (table, field, value) {
        var ga = new GlideAggregate(table);
        ga.addQuery(field, value);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? this._int(ga.getAggregate('COUNT')) : 0;
    },

    _int: function (v) {
        var n = parseInt(v, 10);
        return isNaN(n) ? 0 : n;
    },

    _str: function (v) {
        if (v === null || v === undefined) return '';
        return String(v).replace(/^\s+|\s+$/g, '');
    },

    _env: function (ok, message, data) {
        return { ok: ok, message: message, data: data || {} };
    },

    type: 'CGHPGraphService',
};
