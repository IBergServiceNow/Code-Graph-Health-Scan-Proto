var CGHPBaseline = Class.create();
CGHPBaseline.prototype = {
    initialize: function () {
        this.settings = new CGHPSettings();
        this.security = new CGHPSecurity();
    },

    T: {
        REQUEST: CGHPConstants.TABLES.request,
        ENTRY_POINT: CGHPConstants.TABLES.entry_point,
        RUN: CGHPConstants.TABLES.run,
        NODE: CGHPConstants.TABLES.node,
        FINDING: CGHPConstants.TABLES.finding,
        DECISION: CGHPConstants.TABLES.decision,
    },

    FINISHED: ['complete', 'partial', 'truncated'],
    REMOVED_CAP: 50,
    REOPENED_CAP: 50,
    CANDIDATE_SCAN_CAP: 100,
    DECISION_SCAN_CAP: 5000,
    OLD_BASELINE_DAYS: 30,
    MS_PER_DAY: 86400000,
    GENERIC_ERROR: 'The baseline comparison could not be completed. Details were logged.',
    REUSE_OFF: 'Baseline comparison is turned off (x_snc_code_graph_h.reuse.enabled).',
    NONE_FOUND: 'No earlier comparable analysis.',

    /* ================================================================ public API */

    /**
     * Latest finished run of a comparable analysis (same team, artefact and entry points, within
     * reuse.baseline_max_age_days, visible to the caller). Never the request's latest_run.
     * @param {string} requestSysId
     * @returns {{ok, message, data}} data {} when none / turned off
     */
    findCandidate: function (requestSysId) {
        try {
            var req = this._visibleRequest(requestSysId);
            if (!req) return this._env(false, 'Request not found.', {});
            var eff = this.settings.getEffective(null).values;
            if (!eff.reuse_enabled) return this._env(true, this.REUSE_OFF, {});
            var maxAge = eff.baseline_max_age_days;
            var ctx = this._context(req);

            var run = new GlideRecord(this.T.RUN);
            run.addQuery('status', 'IN', this.FINISHED.join(','));
            run.addQuery('request.artefact_table', ctx.artefact_table);
            run.addQuery('request.artefact', ctx.artefact);
            if (ctx.group) run.addQuery('request.assignment_group', ctx.group);
            else run.addQuery('request.opened_by', ctx.opened_by);
            if (ctx.latest_run) run.addQuery('sys_id', '!=', ctx.latest_run);
            run.orderByDesc('sys_created_on');
            run.setLimit(this.CANDIDATE_SCAN_CAP);
            run.query();
            var epCache = {};
            var visCache = {};
            while (run.next()) {
                if (this._reason(ctx, run, maxAge, epCache, visCache)) continue;
                return this._env(true, 'Earlier comparable analysis found.', this._candidateData(run));
            }
            return this._env(true, this.NONE_FOUND, {});
        } catch (e) {
            return this._fail(e);
        }
    },

    /**
     * Set (or clear with an empty runSysId) the request's baseline run. The run must satisfy the
     * findCandidate rules. Written through the engine-write path.
     */
    setBaseline: function (requestSysId, runSysId) {
        try {
            var req = this._visibleRequest(requestSysId);
            if (!req) return this._env(false, 'Request not found.', {});
            var reqId = req.getUniqueValue();
            var runId = this._trim(runSysId);
            if (!runId) {
                new CGHPEngine().saveRequestFields(reqId, { baseline_run: '' });
                new CGHPRulebook().logInteraction(reqId, 'reuse_offer', 's2_artefact', '',
                    { decision: 'cleared', baseline: '' }, 'Baseline comparison cleared.');
                return this._env(true, 'Baseline cleared.', { baseline_run: '' });
            }
            var eff = this.settings.getEffective(null).values;
            if (!eff.reuse_enabled) return this._env(false, 'This run cannot be used as a baseline: ' + this.REUSE_OFF, {});
            var run = new GlideRecord(this.T.RUN);
            if (!run.get(runId)) return this._env(false, 'This run cannot be used as a baseline: run not found.', {});
            var reason = this._reason(this._context(req), run, eff.baseline_max_age_days, {}, {});
            if (reason) return this._env(false, 'This run cannot be used as a baseline: ' + reason + '.', {});
            new CGHPEngine().saveRequestFields(reqId, { baseline_run: runId });
            new CGHPRulebook().logInteraction(reqId, 'reuse_offer', 's2_artefact', '',
                { decision: 'accepted', baseline: runId }, 'Baseline set to run ' + (run.getValue('run_number') || '') + '.');
            return this._env(true, 'Baseline set.', this._candidateData(run));
        } catch (e) {
            return this._fail(e);
        }
    },

    /**
     * Diff the request's latest run against its baseline run; writes finding.diff_status of the
     * current run and run.baseline_run. No-op (compared:false) without a finished latest run and a baseline.
     */
    compare: function (requestSysId) {
        try {
            var req = this._visibleRequest(requestSysId);
            if (!req) return this._env(false, 'Request not found.', {});
            var pair = this._pair(req, req.getValue('baseline_run'));
            if (!pair.ok) return this._env(true, pair.message, { compared: false });

            var d = this._diff(pair.cur, pair.base);
            for (var status in d.byStatus) {
                if (d.byStatus.hasOwnProperty(status)) this._setDiffStatus(pair.cur.getUniqueValue(), d.byStatus[status], status);
            }
            var run = new GlideRecord(this.T.RUN);
            if (run.get(pair.cur.getUniqueValue())) {
                run.setValue('baseline_run', pair.base.getUniqueValue());
                run.update();
            }
            new CGHPRulebook().logInteraction(req.getUniqueValue(), 'reuse_offer', 's2_artefact', '',
                { decision: 'compared', baseline: pair.base.getUniqueValue(), counts: d.counts },
                'Compared with baseline run ' + (pair.base.getValue('run_number') || '') + ': ' + d.counts['new'] + ' new, ' +
                    d.counts.resolved + ' resolved, ' + d.counts.changed + ' changed, ' + d.counts.unchanged + ' unchanged, ' +
                    d.counts.not_compared + ' not compared.');
            return this._env(true, 'Comparison with the baseline complete.', {
                compared: true,
                baseline: this._baselineInfo(pair.base),
                counts: d.counts,
                removed: d.removed,
                warnings: d.warnings,
            });
        } catch (e) {
            return this._fail(e);
        }
    },

    /**
     * Link the latest run's findings to the team's active decisions (by finding_key).
     * @returns data {counts: {accepted, ignored, fixed}, reopened: [...]}
     */
    applyDecisions: function (requestSysId) {
        try {
            var req = this._visibleRequest(requestSysId);
            if (!req) return this._env(false, 'Request not found.', {});
            var out = { counts: { accepted: 0, ignored: 0, fixed: 0 }, reopened: [] };
            var runId = String(req.getValue('latest_run') || '');
            var team = String(req.getValue('assignment_group') || '');
            if (!runId || !team) return this._env(true, 'No team decisions to apply.', out);

            // finding_key -> [{id, decision, rule_id, location}] of the current run
            var byKey = {};
            var keys = [];
            var f = new GlideRecord(this.T.FINDING);
            f.addQuery('run', runId);
            f.addNotNullQuery('finding_key');
            f.query();
            while (f.next()) {
                var k = f.getValue('finding_key');
                if (!byKey.hasOwnProperty(k)) {
                    byKey[k] = [];
                    keys.push(k);
                }
                byKey[k].push({ id: f.getUniqueValue(), decision: f.getValue('decision') || '', rule_id: this._ruleId(f), location: this._location(f) });
            }
            if (!keys.length) return this._env(true, 'No team decisions to apply.', out);

            // newest active decision per key wins. Keys can contain commas (normalised snippet), so
            // the team's active decisions are matched in script instead of an IN query.
            var decisions = {};
            var d = new GlideRecord(this.T.DECISION);
            d.addQuery('active', true);
            d.addQuery('team', team);
            d.orderByDesc('sys_updated_on');
            d.setLimit(this.DECISION_SCAN_CAP);
            d.query();
            while (d.next()) {
                var dk = d.getValue('finding_key') || '';
                if (!byKey.hasOwnProperty(dk) || decisions.hasOwnProperty(dk)) continue;
                decisions[dk] = {
                    id: d.getUniqueValue(),
                    decision: d.getValue('decision') || '',
                    reason: d.getValue('reason') || '',
                    decided_by: d.getDisplayValue('decided_by') || '',
                };
            }

            var stale = [];
            for (var j = 0; j < keys.length; j++) {
                var key = keys[j];
                var list = byKey[key];
                var dec = decisions[key];
                if (!dec) {
                    for (var s = 0; s < list.length; s++) if (list[s].decision) stale.push(list[s].id);
                    continue;
                }
                var gr = new GlideRecord(this.T.FINDING);
                gr.addQuery('run', runId);
                gr.addQuery('finding_key', key);
                gr.setValue('decision', dec.id);
                gr.updateMultiple();
                if (out.counts.hasOwnProperty(dec.decision)) out.counts[dec.decision] += list.length;
                if (dec.decision === 'fixed' && out.reopened.length < this.REOPENED_CAP) {
                    out.reopened.push({
                        finding_key: key,
                        rule_id: list[0].rule_id,
                        location: list[0].location,
                        reason: dec.reason,
                        decided_by: dec.decided_by,
                    });
                }
            }
            // findings linked earlier to a decision that is no longer active lose the link
            if (stale.length) this._setField(runId, stale, 'decision', '');
            var total = out.counts.accepted + out.counts.ignored + out.counts.fixed;
            return this._env(true, total ? 'Team decisions applied to ' + total + ' findings.' : 'No team decisions to apply.', out);
        } catch (e) {
            return this._fail(e);
        }
    },

    /**
     * Read-only comparison summary of a run (default: the request's latest run). No writes.
     * @param {string} requestSysId
     * @param {string} [runSysId] must belong to the request
     */
    getComparison: function (requestSysId, runSysId) {
        try {
            var req = this._visibleRequest(requestSysId);
            if (!req) return this._env(false, 'Request not found.', { compared: false });
            var runId = this._trim(runSysId) || String(req.getValue('latest_run') || '');
            var cur = new GlideRecord(this.T.RUN);
            if (!runId || !cur.get(runId) || String(cur.getValue('request')) !== req.getUniqueValue()) {
                return this._env(true, 'No comparison.', { compared: false });
            }
            var decisions = this._decisionCounts(runId);
            var baseId = String(cur.getValue('baseline_run') || '');
            if (!baseId) return this._env(true, 'No comparison.', { compared: false, decisions: decisions });
            var base = new GlideRecord(this.T.RUN);
            if (!base.get(baseId) || !this._canSeeRun(base)) {
                return this._env(true, 'The baseline analysis is not available.', { compared: false, decisions: decisions });
            }
            var d = this._diff(cur, base);
            var counts = { 'new': 0, resolved: d.counts.resolved, changed: 0, unchanged: 0, not_compared: d.counts.not_compared };
            var ga = new GlideAggregate(this.T.FINDING);
            ga.addQuery('run', runId);
            ga.addAggregate('COUNT');
            ga.groupBy('diff_status');
            ga.query();
            while (ga.next()) {
                var s = ga.getValue('diff_status') || '';
                if (s === 'new' || s === 'changed' || s === 'unchanged') counts[s] += parseInt(ga.getAggregate('COUNT'), 10) || 0;
            }
            return this._env(true, 'Comparison with the baseline.', {
                compared: true,
                baseline: this._baselineInfo(base),
                counts: counts,
                removed: d.removed,
                warnings: d.warnings,
                decisions: decisions,
            });
        } catch (e) {
            return this._fail(e, { compared: false });
        }
    },

    /* ================================================================ candidate rules */

    _context: function (req) {
        return {
            id: req.getUniqueValue(),
            group: String(req.getValue('assignment_group') || ''),
            opened_by: String(req.getValue('opened_by') || ''),
            artefact_table: String(req.getValue('artefact_table') || ''),
            artefact: String(req.getValue('artefact') || ''),
            latest_run: String(req.getValue('latest_run') || ''),
            entry_points: this._entryPoints(req.getUniqueValue()),
        };
    },

    /** '' when the run is a valid baseline for the request context, else the refusal reason. */
    _reason: function (ctx, run, maxAge, epCache, visCache) {
        var runId = run.getUniqueValue();
        if (this.FINISHED.indexOf(run.getValue('status')) === -1) return 'the run is not finished';
        if (ctx.latest_run && runId === ctx.latest_run) return 'it is the current analysis run';
        var other = new GlideRecord(this.T.REQUEST);
        if (!other.get(run.getValue('request'))) return 'its request was not found';
        var otherId = other.getUniqueValue();
        if (ctx.group) {
            if (String(other.getValue('assignment_group') || '') !== ctx.group) return 'it belongs to another team';
        } else if (String(other.getValue('opened_by') || '') !== ctx.opened_by) {
            return 'it belongs to another team';
        }
        if (String(other.getValue('artefact_table') || '') !== ctx.artefact_table || String(other.getValue('artefact') || '') !== ctx.artefact) {
            return 'it analysed another artefact';
        }
        var age = this._ageDays(run);
        if (age === null || age > maxAge) return 'it is older than ' + maxAge + ' days (x_snc_code_graph_h.reuse.baseline_max_age_days)';
        if (!epCache.hasOwnProperty(otherId)) epCache[otherId] = otherId === ctx.id ? ctx.entry_points : this._entryPoints(otherId);
        if (epCache[otherId] !== ctx.entry_points) return 'it used other entry points';
        if (!visCache.hasOwnProperty(otherId)) visCache[otherId] = this.security.canSeeRequest(other);
        if (!visCache[otherId]) return 'it is not visible to you';
        return '';
    },

    /** Sorted 'field_name|function_name' list of a request's entry points as one string. */
    _entryPoints: function (requestId) {
        var list = [];
        var ep = new GlideRecord(this.T.ENTRY_POINT);
        ep.addQuery('request', requestId);
        ep.query();
        while (ep.next()) {
            list.push((ep.getValue('field_name') || 'script') + '|' + (this._trim(ep.getValue('function_name')) || '__body__'));
        }
        list.sort();
        return list.join(',');
    },

    /** Whole days since the run ended (created when ended_at is empty); null when unknown. */
    _ageDays: function (run) {
        var t = run.getValue('ended_at') || run.getValue('sys_created_on');
        if (!t) return null;
        var gdt = new GlideDateTime(t);
        var ms = new GlideDateTime().getNumericValue() - gdt.getNumericValue();
        return Math.max(0, Math.floor(ms / this.MS_PER_DAY));
    },

    _candidateData: function (run) {
        var info = this._baselineInfo(run);
        var findings = { high: 0, medium: 0, low: 0 };
        var ga = new GlideAggregate(this.T.FINDING);
        ga.addQuery('run', run.getUniqueValue());
        ga.addAggregate('COUNT');
        ga.groupBy('severity');
        ga.query();
        while (ga.next()) {
            var sv = ga.getValue('severity') || '';
            if (findings.hasOwnProperty(sv)) findings[sv] += parseInt(ga.getAggregate('COUNT'), 10) || 0;
        }
        info.findings = findings;
        info.age_days = this._ageDays(run);
        return info;
    },

    _baselineInfo: function (run) {
        return {
            run_sys_id: run.getUniqueValue(),
            request_number: run.request.nil() ? '' : String(run.request.number),
            run_number: parseInt(run.getValue('run_number'), 10) || 0,
            ended_at: run.getValue('ended_at') || '',
        };
    },

    /* ================================================================ diff */

    /** Current (latest, finished) and baseline run of a request, both visible. */
    _pair: function (req, baselineId) {
        var curId = String(req.getValue('latest_run') || '');
        var baseId = String(baselineId || '');
        if (!curId || !baseId) return { ok: false, message: 'No baseline to compare with.' };
        if (curId === baseId) return { ok: false, message: 'The baseline is the current run.' };
        var cur = new GlideRecord(this.T.RUN);
        if (!cur.get(curId) || this.FINISHED.indexOf(cur.getValue('status')) === -1) {
            return { ok: false, message: 'The current analysis is not finished.' };
        }
        var base = new GlideRecord(this.T.RUN);
        if (!base.get(baseId) || !this._canSeeRun(base)) return { ok: false, message: 'The baseline analysis is not available.' };
        return { ok: true, cur: cur, base: base };
    },

    _canSeeRun: function (run) {
        var reqId = run.getValue('request');
        return !!reqId && this.security.canSeeRequest(reqId);
    },

    /**
     * Pure diff (no writes): byStatus {status: [current finding sys_ids]}, counts, removed (baseline
     * findings resolved / not compared, capped), warnings.
     */
    _diff: function (cur, base) {
        var curNodes = this._nodes(cur.getUniqueValue());
        var baseNodes = this._nodes(base.getUniqueValue());
        var curF = this._findings(cur.getUniqueValue());
        var baseF = this._findings(base.getUniqueValue());
        var baseByKey = {};
        var i;
        for (i = 0; i < baseF.length; i++) if (baseF[i].key && !baseByKey.hasOwnProperty(baseF[i].key)) baseByKey[baseF[i].key] = baseF[i];
        var curKeys = {};
        var byStatus = {};
        var counts = { 'new': 0, resolved: 0, changed: 0, unchanged: 0, not_compared: 0 };

        for (i = 0; i < curF.length; i++) {
            var f = curF[i];
            var status = 'new';
            if (f.key) curKeys[f.key] = true;
            if (f.key && baseByKey.hasOwnProperty(f.key)) {
                var cn = curNodes.byId[f.node];
                var nodeKey = cn ? cn.key : '';
                var bn = nodeKey && baseNodes.byKey.hasOwnProperty(nodeKey) ? baseNodes.byKey[nodeKey] : baseNodes.byId[baseByKey[f.key].node];
                var cfp = cn ? cn.fp : '';
                var bfp = bn ? bn.fp : '';
                status = !cfp || !bfp || cfp === bfp ? 'unchanged' : 'changed';
            }
            if (!byStatus[status]) byStatus[status] = [];
            byStatus[status].push(f.id);
            counts[status]++;
        }

        var removed = [];
        var seen = {};
        for (i = 0; i < baseF.length; i++) {
            var b = baseF[i];
            if (!b.key || curKeys.hasOwnProperty(b.key) || seen.hasOwnProperty(b.key)) continue;
            seen[b.key] = true;
            var bnode = baseNodes.byId[b.node];
            var cnode = bnode && curNodes.byKey.hasOwnProperty(bnode.key) ? curNodes.byKey[bnode.key] : null;
            var st = cnode && cnode.type === 'analysed' ? 'resolved' : 'not_compared';
            counts[st]++;
            if (removed.length < this.REMOVED_CAP) {
                removed.push({ rule_id: b.rule_id, rule_name: b.rule_name, severity: b.severity, location: b.location, status: st });
            }
        }
        return { byStatus: byStatus, counts: counts, removed: removed, warnings: this._warnings(cur, base) };
    },

    /** Nodes of a run: byId {sys_id: {key, fp, type}}, byKey {key: same}. */
    _nodes: function (runId) {
        var out = { byId: {}, byKey: {} };
        var n = new GlideRecord(this.T.NODE);
        n.addQuery('run', runId);
        n.query();
        while (n.next()) {
            var key = [n.getValue('artefact_table') || '', n.getValue('artefact') || '', n.getValue('function_name') || '', n.getValue('field_name') || ''].join('|');
            var e = { key: key, fp: n.getValue('code_fingerprint') || '', type: n.getValue('node_type') || '' };
            out.byId[n.getUniqueValue()] = e;
            // prefer the analysed node when the same key exists more than once
            if (!out.byKey.hasOwnProperty(key) || (e.type === 'analysed' && out.byKey[key].type !== 'analysed')) out.byKey[key] = e;
        }
        return out;
    },

    _findings: function (runId) {
        var out = [];
        var f = new GlideRecord(this.T.FINDING);
        f.addQuery('run', runId);
        f.query();
        while (f.next()) {
            out.push({
                id: f.getUniqueValue(),
                key: f.getValue('finding_key') || '',
                node: f.getValue('node') || '',
                severity: f.getValue('severity') || 'info',
                rule_id: this._ruleId(f),
                rule_name: f.rule.nil() ? '' : String(f.rule.name || ''),
                location: this._location(f),
            });
        }
        return out;
    },

    _ruleId: function (f) {
        if (!f.rule.nil()) return String(f.rule.rule_id || '');
        var key = String(f.getValue('finding_key') || '');
        return key.indexOf('|') > 0 ? key.substring(0, key.indexOf('|')) : '';
    },

    /** 'artefact.function line N' */
    _location: function (f) {
        var name = f.node.nil() ? '' : String(f.node.artefact_name || '');
        var fn = f.node.nil() ? '' : String(f.node.function_name || '');
        var label = fn && name.indexOf(fn) === -1 ? name + '.' + (fn === '__body__' ? 'body' : fn) : name;
        return label + ' line ' + (parseInt(f.getValue('line'), 10) || 0);
    },

    _warnings: function (cur, base) {
        var w = [];
        var cv = cur.getValue('rulebook_version') || '';
        var bv = base.getValue('rulebook_version') || '';
        if (cv !== bv) {
            w.push('Different rulebook version (baseline ' + (bv || 'unknown') + ', current ' + (cv || 'unknown') +
                '): rule changes can show up as new or resolved findings.');
        }
        var cs = this._snapValues(cur);
        var bs = this._snapValues(base);
        var limits = { max_depth: 'max depth', max_nodes: 'max nodes' };
        for (var k in limits) {
            if (!limits.hasOwnProperty(k)) continue;
            var a = bs[k];
            var b = cs[k];
            if (a !== undefined && b !== undefined && String(a) !== String(b)) {
                w.push('Different ' + limits[k] + ' (baseline ' + a + ', current ' + b + '): the runs may cover different code.');
            }
        }
        if (cur.getValue('status') === 'truncated') {
            w.push('The current run was truncated (' + (cur.getValue('truncated_reason') || 'limit') + '): code it did not reach is shown as not compared.');
        }
        if (base.getValue('status') === 'truncated') {
            w.push('The baseline run was truncated (' + (base.getValue('truncated_reason') || 'limit') + '): findings in code it did not reach show up as new.');
        }
        var age = this._ageDays(base);
        if (age !== null && age > this.OLD_BASELINE_DAYS) w.push('Info: the baseline is ' + age + ' days old.');
        return w;
    },

    _snapValues: function (run) {
        var raw = run.getValue('settings_snapshot');
        if (!raw) return {};
        try {
            var s = JSON.parse(String(raw));
            return (s && s.values) || s || {};
        } catch (e) {
            return {};
        }
    },

    _setDiffStatus: function (runId, ids, status) {
        this._setField(runId, ids, 'diff_status', status);
    },

    /** Set one field on findings of a run (plain GlideRecord, updateMultiple in chunks). */
    _setField: function (runId, ids, field, value) {
        for (var i = 0; i < ids.length; i += 500) {
            var gr = new GlideRecord(this.T.FINDING);
            gr.addQuery('run', runId);
            gr.addQuery('sys_id', 'IN', ids.slice(i, i + 500).join(','));
            gr.setValue(field, value);
            gr.updateMultiple();
        }
    },

    /** {accepted, ignored, fixed} counts of a run's findings linked to a decision. */
    _decisionCounts: function (runId) {
        var out = { accepted: 0, ignored: 0, fixed: 0 };
        var f = new GlideRecord(this.T.FINDING);
        f.addQuery('run', runId);
        f.addNotNullQuery('decision');
        f.setLimit(1000);
        f.query();
        while (f.next()) {
            var d = String(f.decision.decision || '');
            if (out.hasOwnProperty(d)) out[d]++;
        }
        return out;
    },

    /* ================================================================ helpers */

    _visibleRequest: function (requestSysId) {
        var id = this._trim(requestSysId);
        if (!id) return null;
        var req = new GlideRecord(this.T.REQUEST);
        if (!req.get(id)) return null;
        if (!this.security.canSeeRequest(req)) return null;
        return req;
    },

    _fail: function (e, data) {
        try {
            gs.error('Code Graph Health Scan baseline error: ' + String(e));
        } catch (ignoreLog) {
            // logging must not break the error path
        }
        return this._env(false, this.GENERIC_ERROR, data || {});
    },

    _env: function (ok, message, data) {
        return { ok: !!ok, message: message || '', data: data || {} };
    },

    _trim: function (v) {
        return v === null || v === undefined ? '' : String(v).trim();
    },

    type: 'CGHPBaseline',
};
