var CGHPEngine = Class.create();
CGHPEngine.prototype = {
    initialize: function () {
        this.parser = new CGHPParser();
        this.rulebook = new CGHPRulebook();
        this.settings = new CGHPSettings();
    },

    /** O18: table names come from CGHPConstants (single source). */
    T: {
        REQUEST: CGHPConstants.TABLES.request,
        ENTRY_POINT: CGHPConstants.TABLES.entry_point,
        RUN: CGHPConstants.TABLES.run,
        NODE: CGHPConstants.TABLES.node,
        JUMP: CGHPConstants.TABLES.jump,
        TRIGGER: CGHPConstants.TABLES.trigger,
        TRIG_BR: CGHPConstants.TABLES.trig_br,
        FINDING: CGHPConstants.TABLES.finding,
        RULE: CGHPConstants.TABLES.rule,
        EVIDENCE: CGHPConstants.TABLES.evidence,
        INTERACTION: CGHPConstants.TABLES.interaction,
    },

    /** O18: artefact type -> artefact table (CGHPConstants.ARTEFACT_TABLES). */
    A: CGHPConstants.ARTEFACT_TABLES,

    /** db_op.op -> trigger operation (null = not a trigger point). */
    TRIGGER_OPS: {
        insert: 'insert',
        update: 'update',
        delete: 'delete',
        query: 'query',
        get: 'query',
        update_multiple: 'update_multiple',
        delete_multiple: 'delete_multiple',
    },

    /** trigger operation -> sys_script action flag. */
    ACTION_FIELD: {
        insert: 'action_insert',
        update: 'action_update',
        delete: 'action_delete',
        query: 'action_query',
        update_multiple: 'action_update',
        delete_multiple: 'action_delete',
    },

    SEVERITIES: ['high', 'medium', 'low', 'info'],

    /** Built-in rule texts (catalogue records may override severity and improvement). */
    RULES: {
        'PERF-QUERY-IN-LOOP': {
            severity: 'high',
            problem: 'A database query runs inside a loop.',
            impact: 'One round trip to the database per iteration; cost grows linearly with the outer result set.',
            improvement: 'Collect the keys in the loop and run one query with an IN condition (or a GlideAggregate) outside the loop.',
            suggested:
                "var ids = [];\nwhile (outer.next()) { ids.push(outer.getValue('ref')); }\nvar gr = new GlideRecord(table);\ngr.addQuery('sys_id', 'IN', ids.join(','));\ngr.query();",
        },
        'PERF-DML-IN-LOOP': {
            severity: 'high',
            problem: 'A record is inserted, updated or deleted inside a loop.',
            impact: 'Each iteration is a separate write that runs the Business Rules of the target table.',
            improvement: 'Use a set-based operation (updateMultiple / deleteMultiple) or move the write out of the loop.',
            suggested:
                "var gr = new GlideRecord(table);\ngr.addQuery('field', value);\ngr.setValue('field', newValue);\ngr.updateMultiple();",
        },
        'PERF-ROWCOUNT': {
            severity: 'medium',
            problem: 'getRowCount() is used to count records.',
            impact: 'All matching rows are fetched only to be counted.',
            improvement: 'Use GlideAggregate with COUNT.',
            suggested:
                "var ga = new GlideAggregate(table);\nga.addAggregate('COUNT');\nga.query();\nvar n = ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) : 0;",
        },
        'PERF-UNBOUNDED': {
            severity: 'medium',
            problem: 'A query runs without any filter or limit.',
            impact: 'The whole table is read; cost grows with table size.',
            improvement: 'Add a filter (addQuery / addEncodedQuery) and/or setLimit().',
            suggested: "gr.addQuery('active', true);\ngr.setLimit(100);\ngr.query();",
        },
        'PERF-LOG-HOTPATH': {
            severity: 'low',
            problem: 'A log statement runs inside a loop.',
            impact: 'One syslog write per iteration slows the transaction and floods the log.',
            improvement: 'Log once after the loop (summary) or guard the statement with a debug property.',
            suggested: "var count = 0;\nwhile (gr.next()) { count++; }\ngs.info('processed ' + count);",
        },
        'PERF-GETXMLWAIT': {
            severity: 'high',
            problem: 'GlideAjax.getXMLWait() blocks the browser until the server answers.',
            impact: 'The user interface freezes for the whole round trip.',
            improvement: 'Use the asynchronous getXMLAnswer() / getXML() with a callback.',
            suggested: 'ga.getXMLAnswer(function (answer) {\n    // handle answer\n});',
        },
    },

    /* ================================================================ public API */

    /**
     * Run the analysis for a started request to completion (synchronous, never pauses).
     * O18: thin alias of start() with pausing disabled.
     * @param {string} requestSysId
     * @returns {{ok: boolean, message: string, data: Object}} never throws
     */
    run: function (requestSysId) {
        return this.start(requestSysId, { noPause: true });
    },

    /** T5: generic message returned on engine failures; details go to the system log (gs.error). */
    INTERNAL_ERROR: 'The analysis stopped because of an internal error. Details were logged.',

    PAUSE_OPTIONS: ['continue', 'skip', 'stop'],
    ANNOUNCE_CAP: 40,
    RESULT_CAPS: { findings: 5, triggers: 10, not_followed: 10, jump_log: 30, brs: 8 },

    /**
     * Start the analysis for a started request and honour its mode: in step_through the crawl
     * pauses before each cross-artefact jump (resume with resume()). Narrated never pauses.
     * @param {string} requestSysId
     * @param {Object} [opts] { noPause: boolean } - run() passes noPause (crawl to completion in any mode)
     * @returns {{ok, message, data}} data: run_sys_id, status, analysis_status, counts, announcements, pending_decision
     */
    start: function (requestSysId, opts) {
        var st = null;
        try {
            var req = new GlideRecord(this.T.REQUEST);
            if (!requestSysId || !req.get(requestSysId)) return this._env(false, 'Request not found.', {});
            if (req.getValue('analysis_status') !== 'running') {
                return this._env(false, 'Request must be started first', {
                    analysis_status: req.getValue('analysis_status'),
                });
            }
            st = this._newState(req);
            st.pauseEnabled = st.mode === 'step_through' && !(opts && opts.noPause);
            // R6: boundary / unresolved extension pauses in narrated and step_through (never for run())
            st.extEnabled = !(opts && opts.noPause);
            this._createRun(st);
            this._seedEntryPoints(st);
            return this._crawlAndSettle(st);
        } catch (e) {
            var err = e && e.message ? e.message : String(e);
            this._markFailed(st, err);
            return this._env(false, this.INTERNAL_ERROR, st && st.runId ? { run_sys_id: st.runId } : {});
        }
    },

    /**
     * Apply the user's decision for the pending cross jump and keep crawling.
     * @param {string} runSysId
     * @param {string} decision continue | skip | stop
     * @param {string} [requestSysId] optional (T1): when passed, the run must belong to this request
     */
    resume: function (runSysId, decision, requestSysId) {
        var st = null;
        try {
            var d = this._trim(decision).toLowerCase();
            if (this.PAUSE_OPTIONS.indexOf(d) === -1) {
                return this._env(false, 'Decision must be continue, skip or stop.', { options: this.PAUSE_OPTIONS.slice() });
            }
            var run = new GlideRecord(this.T.RUN);
            if (!runSysId || !run.get(runSysId)) return this._env(false, 'Run not found.', {});
            if (!this._runMatchesRequest(run, requestSysId)) return this._env(false, this.RUN_MISMATCH, {});
            var saved = this._parseJson(run.getValue('crawl_state'));
            if (run.getValue('phase') === 'awaiting_user' && saved && saved.pendingExt) {
                // R6: the pending decision is an extension (boundary / unresolved), not a cross jump
                return this._env(false, 'Stale or invalid decision: the pending decision is a ' + saved.pendingExt.kind +
                    ' reference - decide it with add, assert or skip.', {
                    run_sys_id: runSysId,
                    pending_decision: this._parseJson(run.getValue('pending_decision')),
                });
            }
            if (run.getValue('phase') !== 'awaiting_user' || !saved || !saved.pending) {
                return this._env(false, 'No pending decision', { run_sys_id: runSysId, status: run.getValue('status') });
            }
            var req = new GlideRecord(this.T.REQUEST);
            if (!req.get(run.getValue('request'))) return this._env(false, 'Request not found.', {});

            st = this._restoreState(req, run, saved);
            var p = st.pending;
            st.pending = null;
            st.pendingPublic = null;

            var jumpDecision = d === 'continue' ? 'user_continue' : 'user_skip';
            if (d === 'continue') {
                this._releaseDeferred(st, p, jumpDecision);
                this._announce(st, 'jump', 'decision', '\u25b6 #' + p.sequence + ' continue \u2192 ' + this._toText(p.to));
            } else {
                this._skipDeferred(st, p);
                this._announce(st, 'jump', 'decision', '\u21b7 #' + p.sequence + ' skipped \u2192 ' + this._toText(p.to) + ' \u2014 not analysed');
            }
            this.rulebook.logInteraction(
                st.reqId,
                'jump_decision',
                's5_analysis',
                '',
                { sequence: p.sequence, decision: d },
                'Jump #' + p.sequence + ': ' + d + '.'
            );
            this._updateRecord(this.T.RUN, st.runId, { pending_decision: '', phase: 'crawling' });

            if (d === 'stop') {
                st.truncated = 'user_stop';
                this._announce(st, 'stop', 'user_stop', '\u25a0 stop \u00b7 stopped by you at #' + p.sequence + ' \u2014 results are partial');
                this._finish(st);
                return this._env(true, this._finishMessage(st), this._callData(st));
            }

            var r = new GlideRecord(this.T.REQUEST);
            if (r.get(st.reqId)) {
                r.setValue('analysis_status', 'running');
                this._saveRequest(r);
            }
            st.req = r;
            return this._crawlAndSettle(st);
        } catch (e) {
            var err = e && e.message ? e.message : String(e);
            this._markFailed(st, err);
            return this._env(false, this.INTERNAL_ERROR, st && st.runId ? { run_sys_id: st.runId } : {});
        }
    },

    /* ================================================================ R6: boundary extension / unresolved assertion */

    EXT_OPTIONS: ['add', 'skip', 'assert'],
    EXT_LIMIT_PROPERTY: 'x_snc_code_graph_h.limits.max_boundary_extensions',
    ASSERT_FORMAT_MESSAGE: 'Provide one Script Include name, optionally with one method.',
    ASSERT_BULK_WORDS: ['all', '*', 'any', 'every'],

    /**
     * R6: apply the user's decision for the pending extension (boundary or unresolved reference)
     * and keep crawling. Same envelope as resume().
     * @param {string} runSysId
     * @param {string} decision add (boundary) | assert (unresolved) | skip (both)
     * @param {string} [target] assert only: 'Name', 'Name.method', 'scope.Name' or 'scope.Name.method'
     * @param {string} [requestSysId] optional (T1): when passed, the run must belong to this request
     */
    decideExtension: function (runSysId, decision, target, requestSysId) {
        var st = null;
        try {
            var d = this._trim(decision).toLowerCase();
            if (this.EXT_OPTIONS.indexOf(d) === -1) {
                return this._env(false, 'Decision must be add, assert or skip.', { options: this.EXT_OPTIONS.slice() });
            }
            var run = new GlideRecord(this.T.RUN);
            if (!runSysId || !run.get(runSysId)) return this._env(false, 'Run not found.', {});
            if (!this._runMatchesRequest(run, requestSysId)) return this._env(false, this.RUN_MISMATCH, {});
            var saved = this._parseJson(run.getValue('crawl_state'));
            if (run.getValue('phase') !== 'awaiting_user' || !saved || !saved.pendingExt) {
                return this._env(false, 'No pending extension decision', { run_sys_id: runSysId, status: run.getValue('status') });
            }
            var c = saved.pendingExt;
            var pubSaved = this._parseJson(run.getValue('pending_decision'));
            if ((d === 'add' && c.kind !== 'boundary') || (d === 'assert' && c.kind !== 'unresolved')) {
                return this._env(false, 'Stale or invalid decision: this ' + c.kind + ' reference allows ' +
                    (c.kind === 'boundary' ? 'add or skip.' : 'assert (provide target) or skip.'), {
                    run_sys_id: runSysId,
                    pending_decision: pubSaved,
                });
            }
            var req = new GlideRecord(this.T.REQUEST);
            if (!req.get(run.getValue('request'))) return this._env(false, 'Request not found.', {});
            st = this._restoreState(req, run, saved);
            var label = this._extLabel(c);
            var ixType = c.kind === 'boundary' ? 'boundary_decision' : 'unresolved_assertion';

            if (d === 'skip') {
                st.pendingExt = null;
                this._updateJumps(st, [c.jump], { status: 'skipped', decision: 'user_skip' });
                this._announce(st, 'jump', 'decision', '\u21b7 #' + c.sequence + ' skipped \u00b7 ' + label + ' \u2014 not followed');
                this.rulebook.logInteraction(st.reqId, ixType, 's5_analysis', 'R6', { decision: 'skip', jump: c.jump, node: c.node },
                    'Reference #' + c.sequence + ' (' + c.kind + '): skipped.');
                return this._continueAfterDecision(st);
            }

            if (d === 'add') {
                var it = c.item || {};
                var addRead = this._secureRead(st, it.table, it.id, it.field || 'script');
                st.pendingExt = null;
                if (!addRead.readable) {
                    // S1: not readable -> no_access leaf, extension not counted
                    this._updateRecord(this.T.NODE, c.node, { node_type: 'no_access' });
                    this._updateJumps(st, [c.jump], { status: 'skipped' });
                    this._announce(st, 'note', 'no_access', '\u26d4 no access \u00b7 ' + label + ' \u2014 not analysed (extension not counted)');
                    this.rulebook.logInteraction(st.reqId, ixType, 's5_analysis', 'R6',
                        { decision: 'add', result: 'no_access', jump: c.jump, node: c.node, used: st.extensionsUsed, cap: st.extCap },
                        'Reference #' + c.sequence + ': add refused, no read access.');
                    return this._continueAfterDecision(st);
                }
                st.extensionsUsed++;
                this._convertLeaf(st, c, {
                    table: it.table,
                    id: it.id,
                    field: it.field || 'script',
                    fn: it.fn || '__body__',
                    language: it.language || 'server',
                    depth: c.depth,
                    name: it.name || '',
                }, { status: 'analysed', decision: 'user_add' });
                this._announce(st, 'jump', 'extension', '\u2795 #' + c.sequence + ' added \u00b7 ' + label + ' (' + st.extensionsUsed +
                    ' of ' + st.extCap + ' extensions used)');
                this.rulebook.logInteraction(st.reqId, ixType, 's5_analysis', 'R6',
                    { decision: 'add', jump: c.jump, node: c.node, used: st.extensionsUsed, cap: st.extCap },
                    'Reference #' + c.sequence + ': added (' + st.extensionsUsed + ' of ' + st.extCap + ').');
                return this._continueAfterDecision(st);
            }

            // assert (unresolved)
            var safeTarget = this._sanitiseTarget(target);
            var parsed = this._parseAssertTarget(target);
            if (!parsed) {
                this.rulebook.logBlocked(
                    st.reqId,
                    { rule: 'R6', message_id: 'MSG-R6', message: this.ASSERT_FORMAT_MESSAGE },
                    { step: 's5_analysis', decision: 'assert', target: safeTarget, jump: c.jump }
                );
                return this._env(false, this.ASSERT_FORMAT_MESSAGE, { run_sys_id: runSysId, pending_decision: pubSaved });
            }
            var si = null;
            var method = '';
            for (var i = 0; i < parsed.length && !si; i++) {
                si = this._findScriptInclude(st, parsed[i].name, c.callerScope || st.appId, false);
                if (si) method = parsed[i].method;
            }
            if (!si) return this._env(false, 'Script Include not found.', { run_sys_id: runSysId, pending_decision: pubSaved });
            var resolvedName = si.api_name || si.name;
            var siFields = {
                artefact_table: this.A.script_include,
                artefact: si.sys_id,
                artefact_name: si.name,
                function_name: method || '__body__',
                field_name: 'script',
                scope: si.scope,
            };
            if (si.scope !== st.appId) {
                // Out of the request's application: recorded as a boundary leaf, not followed, not counted
                st.pendingExt = null;
                siFields.node_type = 'boundary';
                this._updateRecord(this.T.NODE, c.node, siFields);
                this._updateJumps(st, [c.jump], { status: 'skipped', kind: 'boundary' });
                this._announce(st, 'note', 'boundary', '\u26d4 boundary \u00b7 ' + si.name + (method ? '.' + method : '') +
                    ' \u2014 outside the application, not analysed (extension not counted)');
                this.rulebook.logInteraction(st.reqId, ixType, 's5_analysis', 'R6',
                    { decision: 'assert', result: 'boundary', target: safeTarget, resolved_artefact: resolvedName, jump: c.jump, used: st.extensionsUsed, cap: st.extCap },
                    'Reference #' + c.sequence + ': asserted target is outside the application.');
                return this._continueAfterDecision(st);
            }
            var siRead = this._secureRead(st, this.A.script_include, si.sys_id, 'script');
            if (!siRead.readable) {
                st.pendingExt = null;
                siFields.node_type = 'no_access';
                this._updateRecord(this.T.NODE, c.node, siFields);
                this._updateJumps(st, [c.jump], { status: 'skipped' });
                this._announce(st, 'note', 'no_access', '\u26d4 no access \u00b7 ' + si.name + ' \u2014 not analysed (extension not counted)');
                this.rulebook.logInteraction(st.reqId, ixType, 's5_analysis', 'R6',
                    { decision: 'assert', result: 'no_access', target: safeTarget, resolved_artefact: resolvedName, jump: c.jump, used: st.extensionsUsed, cap: st.extCap },
                    'Reference #' + c.sequence + ': asserted target is not readable.');
                return this._continueAfterDecision(st);
            }
            if (method) {
                var targetIr = this._ir(st, this.A.script_include, si.sys_id, 'script', siRead.script, 'server');
                if (!this.parser.hasFunction(targetIr, method)) {
                    return this._env(false, 'Function not found in ' + si.name + '.', { run_sys_id: runSysId, pending_decision: pubSaved });
                }
            }
            st.pendingExt = null;
            st.extensionsUsed++;
            this._convertLeaf(st, c, {
                table: this.A.script_include,
                id: si.sys_id,
                field: 'script',
                fn: method || '__body__',
                language: 'server',
                depth: c.depth,
                name: si.name,
            }, { status: 'analysed', decision: 'user_asserted', reachability: 'user_asserted' });
            this._announce(st, 'jump', 'extension', '\u2795 #' + c.sequence + ' asserted \u00b7 ' + si.name + (method ? '.' + method : '') +
                ' (' + st.extensionsUsed + ' of ' + st.extCap + ' extensions used)');
            this.rulebook.logInteraction(st.reqId, ixType, 's5_analysis', 'R6',
                { decision: 'assert', target: safeTarget, resolved_artefact: resolvedName, jump: c.jump, used: st.extensionsUsed, cap: st.extCap },
                'Reference #' + c.sequence + ': target asserted (' + st.extensionsUsed + ' of ' + st.extCap + ').');
            return this._continueAfterDecision(st);
        } catch (e) {
            this._markFailed(st, String(e));
            return this._env(false, this.INTERNAL_ERROR, st && st.runId ? { run_sys_id: st.runId } : {});
        }
    },

    /** R6: after a valid extension decision continue exactly like resume(). */
    _continueAfterDecision: function (st) {
        st.pendingPublic = null;
        this._updateRecord(this.T.RUN, st.runId, { pending_decision: '', phase: 'crawling' });
        var r = new GlideRecord(this.T.REQUEST);
        if (r.get(st.reqId)) {
            r.setValue('analysis_status', 'running');
            this._saveRequest(r);
        }
        st.req = r;
        return this._crawlAndSettle(st);
    },

    /** R6: assert target as printable text (identifier characters, dots and spaces only, max 80 chars). */
    _sanitiseTarget: function (target) {
        return this._trim(target).replace(/[^\w$. ,*-]/g, '').substring(0, 80);
    },

    /**
     * R6: 'Name' | 'Name.method' | 'scope.Name' | 'scope.Name.method' -> ordered lookup candidates
     * [{name, method}] (two parts: scoped api_name first, then Name.method). null when invalid.
     */
    _parseAssertTarget: function (target) {
        var s = this._trim(target);
        if (!s || s.length > 200) return null;
        var parts = s.split('.');
        if (parts.length < 1 || parts.length > 3) return null;
        for (var i = 0; i < parts.length; i++) {
            if (!/^[A-Za-z_$][\w$]*$/.test(parts[i])) return null;
            if (this.ASSERT_BULK_WORDS.indexOf(parts[i].toLowerCase()) !== -1) return null;
        }
        if (parts.length === 1) return [{ name: parts[0], method: '' }];
        if (parts.length === 3) return [{ name: parts[0] + '.' + parts[1], method: parts[2] }];
        return [
            { name: parts[0] + '.' + parts[1], method: '' },
            { name: parts[0], method: parts[1] },
        ];
    },

    /**
     * R6 leaf conversion: the leaf node of the decided reference becomes the analysed node of the
     * work item (updated in place by _analyse, no duplicate node). When the item key is already known
     * (e.g. asserted target already in the graph) the leaf jumps are re-pointed to that node and the
     * leaf node is deleted (no dangling edges). Later references to the same leaf follow the redirect.
     */
    _convertLeaf: function (st, c, item, jumpFields) {
        var key = this._key(item);
        var leafJumps = this._jumpsTo(st, c.node);
        if (leafJumps.indexOf(c.jump) === -1) leafJumps.push(c.jump);
        var others = [];
        for (var i = 0; i < leafJumps.length; i++) if (leafJumps[i] !== c.jump) others.push(leafJumps[i]);
        st.extRedirect[c.leafKey] = key;

        if (st.keys.hasOwnProperty(key)) {
            var entry = st.keys[key];
            var target = entry.nodeId || '';
            var fields = {};
            for (var f in jumpFields) if (jumpFields.hasOwnProperty(f)) fields[f] = jumpFields[f];
            fields.to_node = target;
            this._updateJumps(st, [c.jump], fields);
            if (others.length) this._updateJumps(st, others, { to_node: target, status: 'analysed' });
            if (!target) {
                for (var w = 0; w < leafJumps.length; w++) entry.waiting.push(leafJumps[w]);
            }
            var leaf = new GlideRecord(this.T.NODE);
            if (leaf.get(c.node) && String(leaf.getValue('run')) === String(st.runId)) {
                leaf.deleteRecord();
                st.nodeCount = Math.max(0, st.nodeCount - 1);
            }
            return;
        }
        item.reuseNodeId = c.node;
        st.keys[key] = { nodeId: '', waiting: leafJumps.slice() };
        this._updateJumps(st, [c.jump], jumpFields);
        if (others.length) this._updateJumps(st, others, { status: 'analysed' });
        // the crawl continues from the added node before the rest of the worklist
        st.queue.unshift(item);
    },

    /** sys_ids of this run's jumps that point to a node. */
    _jumpsTo: function (st, nodeId) {
        var out = [];
        if (!nodeId) return out;
        var gr = new GlideRecord(this.T.JUMP);
        gr.addQuery('run', st.runId);
        gr.addQuery('to_node', nodeId);
        gr.query();
        while (gr.next()) out.push(gr.getUniqueValue());
        return out;
    },

    /** R6: create the node of a work item, or update the converted leaf node in place (reuseNodeId). */
    _itemNode: function (st, item, fields) {
        if (item.reuseNodeId) {
            var gr = new GlideRecord(this.T.NODE);
            if (gr.get(item.reuseNodeId)) {
                for (var f in fields) {
                    if (fields.hasOwnProperty(f) && fields[f] !== null && fields[f] !== undefined) gr.setValue(f, fields[f]);
                }
                gr.update();
                return item.reuseNodeId;
            }
        }
        return this._createNode(st, fields);
    },

    /**
     * R6: a newly recorded boundary / unresolved leaf becomes an extension candidate (queued, decided
     * one at a time in jump-sequence order). T4: leaves at max_depth are never offered. When the cap
     * is 0 or reached, the leaf is only recorded (jump skipped) and the limit is announced once.
     */
    _offerExtension: function (st, leafKey, nodeId, jumpId, nodeFields, ref, ext) {
        if (!st.extEnabled || !ext) return;
        var depth = parseInt(nodeFields.depth, 10) || 0;
        if (depth >= st.limits.max_depth) return;
        var name = String(nodeFields.artefact_name || '');
        var c = {
            kind: ext.kind,
            leafKey: leafKey,
            node: nodeId,
            jump: jumpId,
            sequence: st.jumpSeq,
            depth: depth,
            item: ext.item || null,
            callerScope: st.cur && st.cur.scope ? st.cur.scope : st.appId,
            target: {
                artefact_table: nodeFields.artefact_table || '',
                artefact: nodeFields.artefact || '',
                // T6: dynamic expressions are never used as a name
                artefact_name: this._isIdent(name) ? name : 'dynamic call',
                'function': nodeFields.function_name || '',
                scope_name: this._scopeName(st, nodeFields.scope || ''),
            },
            from: {
                artefact: st.cur ? st.cur.name : '',
                'function': st.cur ? st.cur.fn : '',
                line: ref.line || 0,
            },
            call_expression: String(ref.expression || '').substring(0, 500),
        };
        if (st.extensionsUsed >= st.extCap) {
            this._extensionLimit(st, c);
            return;
        }
        st.extQueue.push(c);
    },

    /** R6 (2c): cap 0 / reached - the leaf stays recorded (jump skipped); announced and logged once per run. */
    _extensionLimit: function (st, c) {
        this._updateJumps(st, [c.jump], { status: 'skipped' });
        if (st.extCapAnnounced) return;
        st.extCapAnnounced = true;
        var text = 'Extension limit reached (' + st.extensionsUsed + ' of ' + st.extCap + ', ' + this.EXT_LIMIT_PROPERTY +
            '): remaining boundary and unresolved references are recorded, not followed.';
        this._announce(st, 'stop', 'extension_limit', text);
        this.rulebook.logInteraction(
            st.reqId,
            'hard_stop',
            's5_analysis',
            'R6',
            { limit: 'max_boundary_extensions', value: st.extensionsUsed, ceiling: st.extCap, run: st.runId },
            text
        );
    },

    /** 'Name.method' text of an extension candidate (never a raw expression). */
    _extLabel: function (c) {
        var t = (c && c.target) || {};
        var name = String(t.artefact_name || '');
        var fn = String(t['function'] || '');
        if (name === 'dynamic call') return 'dynamic call at ' + this._fnLabel(c.from ? c.from['function'] : '') + ' L' + (c.from ? c.from.line : 0);
        return fn && fn !== '__body__' && name.indexOf(fn) === -1 ? name + '.' + fn : name;
    },

    /** Public pending_decision of an extension candidate (type 'extension'). */
    _extPublic: function (st, c) {
        var used = st.extensionsUsed;
        var cap = st.extCap;
        var options = c.kind === 'boundary'
            ? [{ id: 'add', label: 'Add (' + (used + 1) + ' of ' + cap + ' used)' }, { id: 'skip', label: 'Skip' }]
            : [{ id: 'assert', label: 'Provide target' }, { id: 'skip', label: 'Skip' }];
        return {
            type: 'extension',
            kind: c.kind,
            jump: c.jump,
            jump_sys_id: c.jump,
            node: c.node,
            sequence: c.sequence,
            target: c.target,
            to: { artefact_name: c.target.artefact_name, 'function': c.target['function'] },
            from: c.from,
            code: this._codeData(c.call_expression), // T6
            options: options,
            used: used,
            cap: cap,
        };
    },

    /** Extension cap of a finished/paused run: settings snapshot first, else the effective setting. */
    _extCapForRun: function (run, req) {
        var snap = this._parseJson(run.getValue('settings_snapshot'));
        var v = snap && snap.values ? snap.values.max_boundary_extensions : snap ? snap.max_boundary_extensions : undefined;
        var n = parseInt(v, 10);
        if (!isNaN(n)) return n;
        return this.settings.getEffective(req || null).values.max_boundary_extensions;
    },

    /**
     * Result summary of a run for presentation (findings, trigger points, not followed, jump log).
     * @returns {{ok, message, data}}
     */
    getResults: function (runSysId, requestSysId) {
        try {
            var run = new GlideRecord(this.T.RUN);
            if (!runSysId || !run.get(runSysId)) return this._env(false, 'Run not found.', {});
            if (!this._runMatchesRequest(run, requestSysId)) return this._env(false, this.RUN_MISMATCH, {});
            var req = new GlideRecord(this.T.REQUEST);
            var hasReq = req.get(run.getValue('request'));
            var self = this;
            var C = this.RESULT_CAPS;

            // findings totals
            var bySev = { high: 0, medium: 0, low: 0, info: 0 };
            var total = 0;
            var ga = new GlideAggregate(this.T.FINDING);
            ga.addQuery('run', runSysId);
            ga.addAggregate('COUNT');
            ga.groupBy('severity');
            ga.query();
            while (ga.next()) {
                var n = parseInt(ga.getAggregate('COUNT'), 10) || 0;
                var sv = ga.getValue('severity') || 'info';
                bySev[sv] = (bySev[sv] || 0) + n;
                total += n;
            }

            // top findings: high > medium > low > info, then line
            var all = [];
            var f = new GlideRecord(this.T.FINDING);
            f.addQuery('run', runSysId);
            f.setLimit(500);
            f.query();
            while (f.next()) {
                var problem = f.getValue('problem') || '';
                all.push({
                    // Part D: needed by the Decide Finding agent tool
                    finding_sys_id: f.getUniqueValue(),
                    severity: f.getValue('severity') || 'info',
                    rule_id: f.rule.nil() ? this._ruleIdFromProblem(problem) : String(f.rule.rule_id),
                    artefact_name: f.node.nil() ? '' : String(f.node.artefact_name),
                    function_name: f.node.nil() ? '' : String(f.node.function_name),
                    line: parseInt(f.getValue('line'), 10) || 0,
                    problem: problem,
                    improvement: f.getValue('improvement') || '',
                    // T6 (R10): analysed source only in fields named code (comment-stripped, capped, redacted)
                    code: this._codeData(f.getValue('snippet')),
                    // R9 step 2: confirmed | not_observed | runtime_only
                    runtime_status: f.getValue('runtime_status') || '',
                    // Part D: baseline diff status and team decision (when set)
                    diff_status: f.getValue('diff_status') || '',
                });
                if (!f.decision.nil()) {
                    all[all.length - 1].decision = {
                        decision: String(f.decision.decision || ''),
                        reason: String(f.decision.reason || ''),
                        decided_by: f.decision.decided_by.getDisplayValue() || '',
                    };
                }
            }
            all.sort(function (a, b) {
                // Part D: findings ignored by the team go last (still included)
                var ia = a.decision && a.decision.decision === 'ignored' ? 1 : 0;
                var ib = b.decision && b.decision.decision === 'ignored' ? 1 : 0;
                if (ia !== ib) return ia - ib;
                var ra = self.SEVERITIES.indexOf(a.severity);
                var rb = self.SEVERITIES.indexOf(b.severity);
                if (ra !== rb) return ra - rb;
                return a.line - b.line;
            });

            // trigger points with their (not analysed) Business Rules
            var triggers = [];
            var t = new GlideRecord(this.T.TRIGGER);
            t.addQuery('run', runSysId);
            t.orderBy('sys_created_on');
            t.setLimit(C.triggers);
            t.query();
            while (t.next()) {
                var brs = [];
                var b = new GlideRecord(this.T.TRIG_BR);
                b.addQuery('trigger_point', t.getUniqueValue());
                b.orderBy('br_order');
                b.setLimit(C.brs);
                b.query();
                while (b.next()) {
                    brs.push({
                        name: b.business_rule.nil() ? '' : String(b.business_rule.name),
                        when: b.getValue('when_run') || '',
                        order: parseInt(b.getValue('br_order'), 10) || 0,
                        likelihood: b.getValue('likelihood') || '',
                    });
                }
                triggers.push({
                    artefact_name: t.node.nil() ? '' : String(t.node.artefact_name),
                    function_name: t.node.nil() ? '' : String(t.node.function_name),
                    line: parseInt(t.getValue('line'), 10) || 0,
                    operation: t.getValue('operation') || '',
                    table: t.getValue('target_table') || '',
                    in_loop: this._bool(t.getValue('in_loop')),
                    suppressed: this._bool(t.getValue('brs_suppressed')),
                    brs: brs,
                });
            }

            // not followed
            var reasons = {
                boundary: 'outside the application \u2014 not analysed',
                unresolved: 'could not be resolved \u2014 not followed',
                external: 'external call \u2014 not followed',
                skipped_by_user: 'skipped by you \u2014 not analysed',
                no_access: 'no read access \u2014 not analysed',
            };
            var notFollowed = [];
            var nd = new GlideRecord(this.T.NODE);
            nd.addQuery('run', runSysId);
            nd.addQuery('node_type', 'IN', 'boundary,unresolved,external,skipped_by_user,no_access');
            nd.orderBy('depth');
            nd.setLimit(C.not_followed);
            nd.query();
            while (nd.next()) {
                var type = nd.getValue('node_type');
                var fn = nd.getValue('function_name') || '';
                var nm = nd.getValue('artefact_name') || '';
                var label = fn && fn !== '__body__' && nm.indexOf(fn) === -1 ? nm + '.' + fn : nm;
                var nfEntry = { type: type, name: label, reason: reasons[type] || '', decision: this._incomingDecision(runSysId, nd.getUniqueValue()) };
                // T6: unresolved dynamic calls store the call expression as name - expose it only as `code`
                if (type === 'unresolved' && !this._isIdent(label)) {
                    nfEntry.name = 'dynamic call';
                    nfEntry.code = this._codeData(label);
                }
                notFollowed.push(nfEntry);
            }

            // jump log
            var jumpLog = [];
            var j = new GlideRecord(this.T.JUMP);
            j.addQuery('run', runSysId);
            j.orderBy('sequence');
            j.setLimit(C.jump_log);
            j.query();
            while (j.next()) jumpLog.push({ text: this._jumpLogLine(j), code: this._codeData(j.getValue('call_expression')) });

            var counts = {
                nodes: this._count(this.T.NODE, 'run=' + runSysId),
                jumps: this._count(this.T.JUMP, 'run=' + runSysId),
                triggers: this._count(this.T.TRIGGER, 'run=' + runSysId),
                triggered_brs: this._count(this.T.TRIG_BR, 'trigger_point.run=' + runSysId),
                findings: total,
            };
            // R9 step 2 (additive): runtime status counts of the run's findings
            var rs = this._runtimeStatusCounts(runSysId);
            counts.findings_confirmed = rs.confirmed;
            counts.findings_not_observed = rs.not_observed;
            counts.findings_runtime_only = rs.runtime_only;
            // R6 (additive): counted extensions (boundary add / unresolved assertion) and the run's cap
            counts.extensions_used = this._count(this.T.JUMP, 'run=' + runSysId + '^decisionINuser_add,user_asserted');
            counts.extensions_cap = this._extCapForRun(run, hasReq ? req : null);
            var data = {
                run_sys_id: runSysId,
                request_number: hasReq ? req.getValue('number') : '',
                artefact: hasReq ? req.getDisplayValue('artefact') : '',
                mode: run.getValue('mode') || (hasReq ? req.getValue('mode') : ''),
                status: run.getValue('status'),
                analysis_status: hasReq ? req.getValue('analysis_status') : '',
                truncated_reason: run.getValue('truncated_reason') || '',
                counts: counts,
                top_findings: all.slice(0, C.findings),
                findings_total_by_severity: bySev,
                trigger_points: triggers,
                not_followed: notFollowed,
                jump_log: jumpLog,
                runtime_evidence: this._runtimeEvidence(run, hasReq ? req : null, runSysId, rs),
                comparison: this._comparison(hasReq ? req.getUniqueValue() : '', runSysId),
            };
            return this._env(
                true,
                'Run ' + (run.getValue('run_number') || '') + ' (' + data.status + '): ' + total + ' findings (' + bySev.high +
                    ' high), ' + counts.triggers + ' trigger points, ' + counts.nodes + ' nodes.',
                data
            );
        } catch (e) {
            try {
                gs.error('Code Graph Health Scan getResults error (run ' + runSysId + '): ' + (e && e.message ? e.message : e));
            } catch (ignoreLog) {
                // logging must not break the error path
            }
            return this._env(false, 'The results could not be collected. Details were logged.', {});
        }
    },

    /** Part D: read-only baseline comparison of a run for getResults ({compared:false} on any problem). */
    _comparison: function (requestSysId, runSysId) {
        if (!requestSysId) return { compared: false };
        try {
            var res = new CGHPBaseline().getComparison(requestSysId, runSysId);
            return res && res.ok && res.data ? res.data : { compared: false };
        } catch (e) {
            try {
                gs.error('Code Graph Health Scan comparison error (run ' + runSysId + '): ' + String(e));
            } catch (ignoreLog) {
                // logging must not break the results
            }
            return { compared: false };
        }
    },

    /** R6: decision of the first jump (by sequence) into a node ('auto' when none / empty). */
    _incomingDecision: function (runSysId, nodeId) {
        var j = new GlideRecord(this.T.JUMP);
        j.addQuery('run', runSysId);
        j.addQuery('to_node', nodeId);
        j.orderBy('sequence');
        j.setLimit(1);
        j.query();
        return j.next() ? j.getValue('decision') || 'auto' : 'auto';
    },

    /* ================================================================ R9 step 2: runtime evidence (results) */

    RUNTIME_ITEMS_CAP: 15,

    /** Log source table -> label shown in results. */
    SOURCE_LABELS: {
        sys_script_pattern: 'Slow Scripts',
        syslog_app_scope: 'App Log',
        sys_query_pattern: 'Slow Queries',
        syslog_transaction: 'Transactions',
        sys_outbound_http_log: 'Outbound HTTP',
        sysevent: 'Events',
        syslog_cancellation: 'Cancelled Transactions',
    },

    /** Decimal metrics / integer metrics of an evidence row (metrics only, never log content). */
    EVIDENCE_DECIMALS: ['avg_ms', 'max_ms', 'br_time_ms', 'sql_time_ms'],
    EVIDENCE_INTEGERS: ['hit_count', 'br_count', 'error_count'],

    /** @returns {{confirmed: number, not_observed: number, runtime_only: number}} */
    _runtimeStatusCounts: function (runSysId) {
        var out = { confirmed: 0, not_observed: 0, runtime_only: 0 };
        var ga = new GlideAggregate(this.T.FINDING);
        ga.addQuery('run', runSysId);
        ga.addAggregate('COUNT');
        ga.groupBy('runtime_status');
        ga.query();
        while (ga.next()) {
            var s = ga.getValue('runtime_status') || '';
            if (out.hasOwnProperty(s)) out[s] += parseInt(ga.getAggregate('COUNT'), 10) || 0;
        }
        return out;
    },

    /**
     * Runtime evidence block of getResults: window, elevation, sources of the latest log_window
     * interaction and up to RUNTIME_ITEMS_CAP evidence rows (aggregated metrics only).
     */
    _runtimeEvidence: function (run, req, runSysId, statusCounts) {
        var start = run.getValue('log_window_start') || '';
        var end = run.getValue('log_window_end') || '';
        var reqId = req ? req.getUniqueValue() : String(run.getValue('request') || '');
        var out = {
            correlated: !!start,
            skipped: false,
            window_days: req ? parseInt(req.getValue('log_window_days'), 10) || null : null,
            window_start: start,
            window_end: end,
            elevated: false,
            sources: [],
            items: [],
            findings_confirmed: statusCounts.confirmed,
            findings_not_observed: statusCounts.not_observed,
            findings_runtime_only: statusCounts.runtime_only,
        };
        if (!reqId) return out;

        // sources: payload of the latest log_window interaction of the request
        var lw = new GlideRecord(this.T.INTERACTION);
        lw.addQuery('request', reqId);
        lw.addQuery('type', 'log_window');
        lw.orderByDesc('sequence');
        lw.setLimit(1);
        lw.query();
        if (lw.next()) {
            var p = this._parseJson(lw.getValue('payload')) || {};
            if (p.skipped === true) out.skipped = true;
            var src = p.sources || [];
            for (var i = 0; i < src.length; i++) {
                var s = src[i] || {};
                var entry = {
                    source: String(s.source || ''),
                    label: s.label || this.SOURCE_LABELS[s.source] || String(s.source || ''),
                    status: String(s.status || ''),
                    matches: parseInt(s.matches, 10) || 0,
                };
                if (s.reason) entry.reason = String(s.reason);
                out.sources.push(entry);
            }
        }

        // elevated: an elevated_log_read for this request logged by the latest correlation
        if (start) {
            var el = new GlideRecord(this.T.INTERACTION);
            el.addQuery('request', reqId);
            el.addQuery('type', 'elevated_log_read');
            el.addQuery('sys_created_on', '>=', end || start);
            el.setLimit(1);
            el.query();
            out.elevated = el.next();
        }

        // evidence items: highest hit count first
        var ev = new GlideRecord(this.T.EVIDENCE);
        ev.addQuery('run', runSysId);
        ev.orderByDesc('hit_count');
        ev.setLimit(this.RUNTIME_ITEMS_CAP);
        ev.query();
        while (ev.next()) {
            var table = ev.getValue('source_table') || '';
            var item = {
                target: this._evidenceTarget(ev),
                source: this.SOURCE_LABELS[table] || table,
                confidence: ev.getValue('confidence') || '',
            };
            var k;
            for (k = 0; k < this.EVIDENCE_DECIMALS.length; k++) {
                var dv = ev.getValue(this.EVIDENCE_DECIMALS[k]);
                if (dv === null || dv === undefined || dv === '') continue;
                var dn = parseFloat(dv);
                if (!isNaN(dn)) item[this.EVIDENCE_DECIMALS[k]] = dn;
            }
            for (k = 0; k < this.EVIDENCE_INTEGERS.length; k++) {
                var iv = ev.getValue(this.EVIDENCE_INTEGERS[k]);
                if (iv === null || iv === undefined || iv === '') continue;
                var inum = parseInt(iv, 10);
                if (!isNaN(inum)) item[this.EVIDENCE_INTEGERS[k]] = inum;
            }
            out.items.push(item);
        }
        return out;
    },

    /** 'artefact.function' (node evidence) or 'artefact.function line N · operation table' (trigger evidence). */
    _evidenceTarget: function (ev) {
        if (!ev.trigger_point.nil()) {
            var tp = ev.trigger_point;
            var label = this._nodeLabel(String(tp.node.artefact_name || ''), String(tp.node.function_name || ''));
            return label + ' line ' + (parseInt(String(tp.line), 10) || 0) + ' \u00b7 ' + String(tp.operation || '') + ' ' +
                String(tp.target_table || '');
        }
        if (!ev.node.nil()) return this._nodeLabel(String(ev.node.artefact_name || ''), String(ev.node.function_name || ''));
        return '';
    },

    _nodeLabel: function (name, fn) {
        if (!fn) return name;
        return name + '.' + (fn === '__body__' ? 'body' : fn);
    },

    /** R9 step 1: request fields CGHPLogCorrelator may write through the engine-write path. */
    // Part D: baseline_run is written by CGHPBaseline.setBaseline through this path
    SAVE_REQUEST_FIELDS: ['findings_confirmed', 'findings_high', 'findings_medium', 'findings_low', 'log_window_days', 'baseline_run'],

    /**
     * R9 step 1: write engine-owned request counters through the engine-write path (_saveRequest:
     * plain GlideRecord + engine-write flag, reset in finally). Only SAVE_REQUEST_FIELDS are written;
     * analysis_status and every other field are ignored.
     * @param {string} requestSysId
     * @param {Object} fields field -> value
     * @returns {boolean} true when the request was updated
     */
    saveRequestFields: function (requestSysId, fields) {
        if (!requestSysId || !fields) return false;
        var req = new GlideRecord(this.T.REQUEST);
        if (!req.get(requestSysId)) return false;
        var n = 0;
        for (var i = 0; i < this.SAVE_REQUEST_FIELDS.length; i++) {
            var f = this.SAVE_REQUEST_FIELDS[i];
            if (!fields.hasOwnProperty(f) || fields[f] === null || fields[f] === undefined) continue;
            req.setValue(f, fields[f]);
            n++;
        }
        if (n === 0) return false;
        return !!this._saveRequest(req);
    },

    RUN_MISMATCH: 'This analysis run does not belong to the request.',

    /** T1: when a request sys_id is given, the run must reference that request. */
    _runMatchesRequest: function (run, requestSysId) {
        var expected = this._trim(requestSysId);
        if (!expected) return true; // backward compatible: no request given
        return String(run.getValue('request') || '') === expected;
    },

    /**
     * Summary of a run's records (counts by type / kind / severity / rule).
     * @returns {{ok, message, data}}
     */
    describeRun: function (runSysId) {
        try {
            var run = new GlideRecord(this.T.RUN);
            if (!runSysId || !run.get(runSysId)) return this._env(false, 'Run not found.', {});
            var counts = {
                nodes: 0,
                nodes_by_type: {},
                jumps: 0,
                jumps_by_kind: {},
                jumps_by_status: {},
                triggers: 0,
                triggered_brs: 0,
                findings: 0,
                findings_by_severity: { high: 0, medium: 0, low: 0, info: 0 },
                findings_by_rule: {},
            };
            var gr = new GlideRecord(this.T.NODE);
            gr.addQuery('run', runSysId);
            gr.query();
            while (gr.next()) {
                counts.nodes++;
                this._inc(counts.nodes_by_type, gr.getValue('node_type') || 'none');
            }
            gr = new GlideRecord(this.T.JUMP);
            gr.addQuery('run', runSysId);
            gr.query();
            while (gr.next()) {
                counts.jumps++;
                this._inc(counts.jumps_by_kind, gr.getValue('kind') || 'none');
                this._inc(counts.jumps_by_status, gr.getValue('status') || 'none');
            }
            gr = new GlideRecord(this.T.TRIGGER);
            gr.addQuery('run', runSysId);
            gr.query();
            while (gr.next()) counts.triggers++;
            gr = new GlideRecord(this.T.TRIG_BR);
            gr.addQuery('trigger_point.run', runSysId);
            gr.query();
            while (gr.next()) counts.triggered_brs++;
            gr = new GlideRecord(this.T.FINDING);
            gr.addQuery('run', runSysId);
            gr.query();
            while (gr.next()) {
                counts.findings++;
                this._inc(counts.findings_by_severity, gr.getValue('severity') || 'info');
                var ruleId = gr.rule.nil() ? 'unknown' : String(gr.rule.rule_id);
                this._inc(counts.findings_by_rule, ruleId);
            }
            var data = {
                run_sys_id: runSysId,
                run_number: parseInt(run.getValue('run_number'), 10) || 0,
                request_sys_id: run.getValue('request'),
                status: run.getValue('status'),
                phase: run.getValue('phase'),
                truncated_reason: run.getValue('truncated_reason') || '',
                counts: counts,
            };
            return this._env(
                true,
                'Run ' + data.run_number + ' (' + data.status + '): ' + counts.nodes + ' nodes, ' + counts.jumps +
                    ' jumps, ' + counts.triggers + ' trigger points, ' + counts.findings + ' findings.',
                data
            );
        } catch (e) {
            return this._env(false, 'describeRun failed: ' + (e && e.message ? e.message : e), {});
        }
    },

    /* ================================================================ run lifecycle */

    _newState: function (req) {
        var eff = this.settings.getEffective(req).values;
        var limits = {
            max_depth: eff.max_depth,
            max_nodes: eff.max_nodes,
            max_run_seconds: eff.max_run_seconds,
        };
        // Request limits may only make things stricter (R7) - getEffective already applies them, keep a guard
        var rd = parseInt(req.getValue('max_depth'), 10);
        var rn = parseInt(req.getValue('max_nodes'), 10);
        if (rd > 0 && rd < limits.max_depth) limits.max_depth = rd;
        if (rn > 0 && rn < limits.max_nodes) limits.max_nodes = rn;

        var mode = req.getValue('mode') || '';
        return {
            req: req,
            reqId: req.getUniqueValue(),
            appId: String(req.getValue('application') || ''),
            mode: mode === 'narrated' || mode === 'step_through' ? mode : '',
            limits: limits,
            startedMs: new Date().getTime(),
            runId: '',
            runNumber: 0,
            queue: [],
            keys: {}, // node key -> { nodeId, waiting: [jumpIds] }
            extraNodes: {}, // boundary / unresolved / external dedupe
            nodeCount: 0, // all node records created (reporting)
            analysedCount: 0, // O1: analysed nodes only - this is what max_nodes limits
            depthStopped: false, // T4: max_depth hard stop already logged for this run
            findingKeys: {}, // T7: finding_key dedupe (rebuilt from records on resume)
            triggerKeys: {}, // T7: node|line|operation|table -> trigger info (rebuilt on resume)
            jumpSeq: 0,
            triggerCount: 0,
            trigBrCount: 0,
            findings: { high: 0, medium: 0, low: 0, info: 0 },
            truncated: '',
            hadSkip: false,
            workMs: 0, // working (crawl) time only; waiting for the user is excluded
            sliceStartMs: 0,
            pauseEnabled: false,
            pending: null, // deferred cross-jump group the crawl is paused on
            pendingPublic: null,
            // R6: boundary extension / unresolved assertion
            extEnabled: false, // pauses for boundary / unresolved leaves (start() without noPause)
            extCap: typeof eff.max_boundary_extensions === 'number' ? eff.max_boundary_extensions : 3, // x_snc_code_graph_h.limits.max_boundary_extensions (0..10)
            extensionsUsed: 0,
            extCapAnnounced: false,
            extQueue: [], // extension candidates, decided one at a time in jump-sequence order
            pendingExt: null, // extension candidate the crawl is paused on
            extRedirect: {}, // converted leaf key -> work item key
            announcements: [], // since the previous engine call
            annSeq: 0,
            cur: null, // { fn, name } of the item being analysed
            status: '',
            reqStatus: '',
            irCache: {},
            brCache: {},
            hierarchyCache: {},
            ruleCache: null,
            scopeNameCache: {},
            siCache: {},
            artCache: {}, // T10: table|id -> artefact metadata (plain read) or null when missing
            secureCache: {}, // T10: table|id|field -> { readable, script } (GlideRecordSecure read)
        };
    },

    _createRun: function (st) {
        var ga = new GlideAggregate(this.T.RUN);
        ga.addQuery('request', st.reqId);
        ga.addAggregate('COUNT');
        ga.query();
        var existing = ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
        st.runNumber = existing + 1;

        var run = new GlideRecord(this.T.RUN);
        run.initialize();
        run.setValue('request', st.reqId);
        run.setValue('run_number', st.runNumber);
        run.setValue('status', 'running');
        run.setValue('phase', 'crawling');
        if (st.mode) run.setValue('mode', st.mode);
        run.setValue('started_at', new GlideDateTime().getValue());
        run.setValue('settings_snapshot', st.req.getValue('settings_snapshot') || '');
        run.setValue('rulebook_version', st.req.getValue('rulebook_version') || this.settings.getRulebookVersion());
        st.runId = run.insert();
        if (!st.runId) throw new Error('Could not create the analysis run.');
        // T10: no separate request update here - latest_run is written together with the next
        // status transition (_pause / _finish / _markFailed) in one _saveRequest call.
    },

    _seedEntryPoints: function (st) {
        var table = st.req.getValue('artefact_table');
        var artefact = st.req.getValue('artefact');
        var ep = new GlideRecord(this.T.ENTRY_POINT);
        ep.addQuery('request', st.reqId);
        ep.orderBy('ep_order');
        ep.query();
        while (ep.next()) {
            this._enqueue(st, {
                table: table,
                id: artefact,
                field: ep.getValue('field_name') || 'script',
                fn: this._trim(ep.getValue('function_name')) || '__body__',
                language: ep.getValue('language') || 'server',
                depth: 0,
            });
        }
    },

    /** BFS over the worklist with budget checks before each expansion (R7). */
    _crawl: function (st) {
        st.sliceStartMs = new Date().getTime();
        var outcome = 'done';
        while (st.queue.length > 0 || st.extQueue.length > 0) {
            // R6: pending extension candidates are decided before the next worklist item (one at a time)
            if (st.extQueue.length > 0) {
                var cand = st.extQueue.shift();
                if (st.extensionsUsed >= st.extCap) {
                    this._extensionLimit(st, cand);
                    continue;
                }
                if (st.analysedCount >= st.limits.max_nodes) {
                    // node budget exhausted: an added target could not be analysed - no pause, leaf stays recorded
                    continue;
                }
                st.pendingExt = cand;
                outcome = 'paused';
                break;
            }
            var item = st.queue.shift();
            if (item.deferred) {
                if (item.depth >= st.limits.max_depth) {
                    // T4: targets beyond max_depth are never followed - no pause for them
                    this._depthSkip(st, item);
                    continue;
                }
                // Deferred cross-jump group (step-through only): pause before following it
                if (st.pauseEnabled) {
                    st.pending = item;
                    outcome = 'paused';
                    break;
                }
                this._releaseDeferred(st, item, 'auto');
                continue;
            }
            if (item.depth >= st.limits.max_depth) {
                // T4: cut only this branch; shallower items still in the worklist are analysed
                this._depthSkip(st, item);
                continue;
            }
            // O1: only analysed nodes consume the node budget (leaf nodes are recorded for free)
            if (st.analysedCount >= st.limits.max_nodes) {
                this._hardStop(st, 'max_nodes', st.analysedCount, st.limits.max_nodes);
                break;
            }
            var elapsed = Math.floor(this._workMs(st) / 1000);
            if (elapsed >= st.limits.max_run_seconds) {
                this._hardStop(st, 'max_seconds', elapsed, st.limits.max_run_seconds);
                break;
            }
            this._analyse(st, item);
        }
        st.workMs += new Date().getTime() - st.sliceStartMs;
        st.sliceStartMs = 0;
        return outcome;
    },

    /** Working (crawl) milliseconds so far, excluding time spent waiting for the user. */
    _workMs: function (st) {
        return st.workMs + (st.sliceStartMs ? new Date().getTime() - st.sliceStartMs : 0);
    },

    /** Crawl until the worklist is empty, a hard stop, or a step-through pause; then settle and build the envelope. */
    _crawlAndSettle: function (st) {
        var outcome = this._crawl(st);
        if (outcome === 'paused') {
            this._pause(st);
            var p = st.pendingPublic;
            if (p.type === 'extension') {
                var lbl = this._extLabel(st.pendingExt);
                var question = p.kind === 'boundary'
                    ? 'Paused at boundary reference #' + p.sequence + ': ' + lbl + ' is outside the application. Add it (' +
                      (p.used + 1) + ' of ' + p.cap + ' extensions) or skip?'
                    : 'Paused at unresolved reference #' + p.sequence + ': ' + lbl +
                      '. Provide the target Script Include (Name or Name.method) or skip?';
                return this._env(true, question, this._callData(st));
            }
            return this._env(
                true,
                'Paused before jump #' + p.sequence + ': ' + this._fnLabel(p.from['function']) + ' L' + p.from.line +
                    ' \u2192 ' + this._toText(p.to) + '. Continue, skip or stop?',
                this._callData(st)
            );
        }
        this._finish(st);
        return this._env(true, this._finishMessage(st), this._callData(st));
    },

    /** Persist the crawl state and the pending decision, set the request to awaiting_user and trace the pause. */
    _pause: function (st) {
        var p = st.pending;
        var pub;
        var progress;
        var ixText;
        if (st.pendingExt) {
            // R6: extension pause (boundary / unresolved), same persistence as the cross-jump pause
            var c = st.pendingExt;
            pub = this._extPublic(st, c);
            p = { sequence: c.sequence };
            progress = st.nodeCount + ' nodes, paused at ' + c.kind + ' reference #' + c.sequence;
            ixText = 'Paused at ' + c.kind + ' reference #' + c.sequence + ': ' + pub.code;
            this._announce(st, 'jump', 'extension', '\u23f8 #' + c.sequence + ' ' + c.kind + ' \u00b7 ' + this._extLabel(c) +
                ' \u2014 awaiting your decision');
        } else {
            pub = {
                type: 'cross',
                jump_sys_id: p.mainJumpId,
                sequence: p.sequence,
                from: p.from,
                to: p.to,
                code: this._codeData(p.call_expression), // T6: call expression only as capped data in `code`
                options: this.PAUSE_OPTIONS.slice(),
            };
            progress = st.nodeCount + ' nodes, paused before jump #' + p.sequence;
            ixText = 'Paused before jump #' + p.sequence + ': ' + pub.code;
        }
        st.pendingPublic = pub;
        st.status = 'awaiting_user';
        st.reqStatus = 'awaiting_user';

        var run = new GlideRecord(this.T.RUN);
        if (run.get(st.runId)) {
            run.setValue('crawl_state', JSON.stringify(this._serialise(st)));
            run.setValue('pending_decision', JSON.stringify(pub));
            run.setValue('phase', 'awaiting_user');
            run.setValue('working_seconds', Math.floor(st.workMs / 1000));
            run.setValue('node_count', st.nodeCount);
            run.setValue('jump_count', st.jumpSeq);
            run.setValue('trigger_count', st.triggerCount);
            run.setValue('announcement_cursor', st.annSeq);
            run.setValue('progress', progress.substring(0, 250));
            run.update();
        }
        // Normal update so the state sync BR maps awaiting_user to Pending
        var req = new GlideRecord(this.T.REQUEST);
        if (req.get(st.reqId)) {
            req.setValue('findings_high', st.findings.high);
            req.setValue('findings_medium', st.findings.medium);
            req.setValue('findings_low', st.findings.low);
            req.setValue('latest_run', st.runId); // T10: merged into the pause transition
            req.setValue('analysis_status', 'awaiting_user');
            this._saveRequest(req);
        }
        this.rulebook.logInteraction(
            st.reqId,
            'pause',
            's5_analysis',
            '',
            pub,
            ixText
        );
    },

    /** Serialisable crawl state (caches are rebuilt on resume). */
    _serialise: function (st) {
        return {
            v: 1,
            mode: st.mode,
            appId: st.appId,
            limits: st.limits,
            startedMs: st.startedMs,
            workMs: st.workMs,
            runNumber: st.runNumber,
            queue: st.queue,
            keys: st.keys,
            extraNodes: st.extraNodes,
            nodeCount: st.nodeCount,
            analysedCount: st.analysedCount,
            depthStopped: st.depthStopped,
            jumpSeq: st.jumpSeq,
            triggerCount: st.triggerCount,
            trigBrCount: st.trigBrCount,
            findings: st.findings,
            truncated: st.truncated,
            hadSkip: st.hadSkip,
            annSeq: st.annSeq,
            pending: st.pending,
            // R6 (missing in older states: defaults on restore)
            extEnabled: st.extEnabled,
            extCap: st.extCap,
            extensionsUsed: st.extensionsUsed,
            extCapAnnounced: st.extCapAnnounced,
            extQueue: st.extQueue,
            pendingExt: st.pendingExt,
            extRedirect: st.extRedirect,
        };
    },

    _restoreState: function (req, run, saved) {
        var st = this._newState(req);
        st.runId = run.getUniqueValue();
        st.runNumber = saved.runNumber || parseInt(run.getValue('run_number'), 10) || 0;
        st.mode = saved.mode || st.mode;
        st.appId = saved.appId || st.appId;
        if (saved.limits) st.limits = saved.limits;
        st.startedMs = saved.startedMs || st.startedMs;
        st.workMs = saved.workMs || 0;
        st.queue = saved.queue || [];
        st.keys = saved.keys || {};
        st.extraNodes = saved.extraNodes || {};
        st.nodeCount = saved.nodeCount || 0;
        st.analysedCount = typeof saved.analysedCount === 'number' ? saved.analysedCount : st.nodeCount;
        st.depthStopped = !!saved.depthStopped;
        st.jumpSeq = saved.jumpSeq || 0;
        st.triggerCount = saved.triggerCount || 0;
        st.trigBrCount = saved.trigBrCount || 0;
        st.findings = saved.findings || st.findings;
        st.truncated = saved.truncated || '';
        st.hadSkip = !!saved.hadSkip;
        st.annSeq = saved.annSeq || 0;
        st.pending = saved.pending || null;
        st.pauseEnabled = st.mode === 'step_through';
        // R6: backward compatible defaults (0 / false / [])
        st.extEnabled = saved.hasOwnProperty('extEnabled') ? !!saved.extEnabled : true;
        if (typeof saved.extCap === 'number') st.extCap = saved.extCap;
        st.extensionsUsed = typeof saved.extensionsUsed === 'number' ? saved.extensionsUsed : 0;
        st.extCapAnnounced = !!saved.extCapAnnounced;
        st.extQueue = saved.extQueue || [];
        st.pendingExt = saved.pendingExt || null;
        st.extRedirect = saved.extRedirect || {};
        this._rebuildDedupe(st);
        return st;
    },

    /** T7: rebuild the finding / trigger point dedupe sets of a resumed run from its records. */
    _rebuildDedupe: function (st) {
        st.findingKeys = {};
        st.triggerKeys = {};
        if (!st.runId) return;
        var f = new GlideRecord(this.T.FINDING);
        f.addQuery('run', st.runId);
        f.query();
        while (f.next()) {
            var fk = f.getValue('finding_key');
            if (fk) st.findingKeys[fk] = true;
        }
        var t = new GlideRecord(this.T.TRIGGER);
        t.addQuery('run', st.runId);
        t.query();
        while (t.next()) {
            var tbl = t.getValue('target_table') || '';
            st.triggerKeys[this._triggerKey(t.getValue('node'), t.getValue('line'), t.getValue('operation'), tbl)] = {
                id: t.getUniqueValue(),
                table: tbl,
                sync: parseInt(t.getValue('sync_br_count'), 10) || 0,
                asyncCount: parseInt(t.getValue('async_br_count'), 10) || 0,
                suppressed: this._bool(t.getValue('brs_suppressed')),
            };
        }
    },

    /** T7: dedupe key of a trigger point (an unknown table is the empty string). */
    _triggerKey: function (nodeId, line, operation, table) {
        return [nodeId || '', parseInt(line, 10) || 0, operation || '', table || ''].join('|');
    },

    /**
     * T4: an item (or deferred group) is at/after max_depth: it is not analysed, its incoming jumps
     * are marked skipped, and the max_depth hard stop is logged once per run. The crawl continues.
     */
    _depthSkip: function (st, item) {
        var targets = item.deferred ? item.targets || [] : [item];
        for (var i = 0; i < targets.length; i++) {
            var entry = st.keys[this._key(targets[i])];
            if (!entry || entry.nodeId) continue;
            this._updateJumps(st, entry.waiting || [], { status: 'skipped' }); // T10: one set-based write
            entry.waiting = [];
        }
        if (!st.depthStopped) {
            st.depthStopped = true;
            this._hardStop(st, 'max_depth', item.depth, st.limits.max_depth);
        }
    },

    /** O3: jumps still pending_user when the run ends were recorded but not followed -> skipped. */
    _skipPendingJumps: function (st) {
        if (!st || !st.runId) return;
        var gr = new GlideRecord(this.T.JUMP);
        gr.addQuery('run', st.runId);
        gr.addQuery('status', 'pending_user');
        gr.setValue('status', 'skipped');
        gr.updateMultiple();
    },

    /**
     * T10: set the same field values on several jumps of this run with one updateMultiple()
     * (engine tables have no Business Rules). Never used for the request table.
     */
    _updateJumps: function (st, ids, fields) {
        if (!st || !st.runId || !ids || !ids.length) return;
        var gr = new GlideRecord(this.T.JUMP);
        gr.addQuery('run', st.runId);
        gr.addQuery('sys_id', 'IN', ids.join(','));
        for (var f in fields) {
            if (fields.hasOwnProperty(f)) gr.setValue(f, fields[f]);
        }
        gr.updateMultiple();
    },

    /** T5: request updates made by the engine raise the engine-write flag checked by the guard BR. */
    _saveRequest: function (gr) {
        CGHPRulebook.setEngineWrite(true);
        try {
            return gr.update();
        } finally {
            CGHPRulebook.setEngineWrite(false);
        }
    },

    /**
     * T7: keep only items that belong to this slice exclusively - drop items located inside other IR
     * functions nested in the slice range (inner named functions are separate functions). For a Script
     * Include '__body__' slice this leaves only the top-level code outside every method body. Other
     * '__body__' slices (e.g. a Business Rule's executeRule wrapper) keep the whole script.
     */
    _exclusiveItems: function (ir, item, range, items) {
        if (!range || !items || items.length === 0) return items || [];
        if (range.name === '__body__' && item.table !== this.A.script_include) return items;
        var inner = [];
        var fns = (ir && ir.functions) || [];
        for (var i = 0; i < fns.length; i++) {
            var f = fns[i];
            if (f.name === '__body__') continue;
            if (f.start === range.start && f.end === range.end) continue;
            if (f.start >= range.start && f.end <= range.end) inner.push(f);
        }
        if (inner.length === 0) return items;
        var out = [];
        for (var k = 0; k < items.length; k++) {
            var pos = items[k].pos;
            var nested = false;
            for (var n = 0; n < inner.length; n++) {
                if (pos >= inner[n].start && pos <= inner[n].end) {
                    nested = true;
                    break;
                }
            }
            if (!nested) out.push(items[k]);
        }
        return out;
    },

    /** Follow a deferred cross-jump group: targets go to the front of the worklist (same BFS position). */
    _releaseDeferred: function (st, entry, decision) {
        for (var i = entry.targets.length - 1; i >= 0; i--) st.queue.unshift(entry.targets[i]);
        this._updateJumps(st, entry.jumpIds, { status: 'analysed', decision: decision }); // T10
    },

    /** Skip a deferred cross-jump group: skipped_by_user nodes, never crawled. */
    _skipDeferred: function (st, entry) {
        this._updateJumps(st, entry.jumpIds, { status: 'skipped', decision: 'user_skip' }); // T10
        for (var i = 0; i < entry.targets.length; i++) {
            var t = entry.targets[i];
            var nodeId = this._createNode(st, {
                artefact_table: t.table,
                artefact: t.id,
                artefact_name: String(t.name || t.id).substring(0, 200),
                function_name: t.fn,
                field_name: t.field,
                node_type: 'skipped_by_user',
                depth: t.depth,
            });
            this._bindNode(st, t, nodeId);
        }
        st.hadSkip = true;
    },

    /** Data block returned by start / resume / run. */
    _callData: function (st) {
        var data = this._runData(st);
        data.analysis_status = st.reqStatus || '';
        data.pending_decision = st.pendingPublic || null;
        data.announcements = this._capAnnouncements(st.announcements);
        if (st.report) data.report = st.report;
        return data;
    },

    _finishMessage: function (st) {
        var f = st.findings;
        var total = f.high + f.medium + f.low + f.info;
        var label = 'complete';
        if (st.status === 'partial') {
            label = st.truncated === 'user_stop' ? 'partial (stopped by you)' : 'partial (some jumps skipped by you)';
        } else if (st.status === 'truncated') {
            label = 'truncated (' + st.truncated + ')';
        }
        return 'Analysis ' + label + ': ' + total + ' findings (' + f.high + ' high), ' + st.nodeCount + ' nodes, ' +
            st.jumpSeq + ' jumps, ' + st.triggerCount + ' trigger points.';
    },

    /* ================================================================ announcements */

    /** T6 (R10): prose goes in text; analysed source (if any) only in `code`, via _codeData. */
    _announce: function (st, type, kind, text, code) {
        st.annSeq++;
        var a = { seq: st.annSeq, type: type, kind: kind, text: String(text || '') };
        if (code !== undefined && code !== null) a.code = this._codeData(code);
        st.announcements.push(a);
    },

    _capAnnouncements: function (list) {
        var src = list || [];
        if (src.length <= this.ANNOUNCE_CAP) return src.slice();
        var out = src.slice(0, this.ANNOUNCE_CAP);
        out.push({ seq: null, type: 'note', kind: 'more', text: 'and ' + (src.length - this.ANNOUNCE_CAP) + ' more' });
        return out;
    },

    _fnLabel: function (fn) {
        if (!fn) return '';
        return fn === '__body__' ? 'body' : fn + '()';
    },

    _toText: function (to) {
        if (!to) return '';
        return (to.artefact_name ? to.artefact_name + '.' : '') + this._fnLabel(to['function']);
    },

    _fromText: function (st, line) {
        var fn = st.cur ? this._fnLabel(st.cur.fn) : '';
        return (fn ? fn + ' ' : '') + 'L' + (line || 0);
    },

    _announceTrigger: function (st, item, op, operation, table, suppressed, brs, hiddenBrs) {
        var text = '\u26a1 trigger \u00b7 ' + this._fnLabel(item.fn) + ' L' + op.line + ' ' + operation + '() on ' + table;
        if (op.in_loop) text += ' \u00b7 in loop';
        if (suppressed) {
            text += ' \u00b7 setWorkflow(false): BRs suppressed';
        } else if (!brs.length) {
            text += ' \u00b7 no BRs';
        } else {
            var parts = [];
            var cap = 5;
            for (var i = 0; i < brs.length && i < cap; i++) {
                var b = brs[i];
                var lk = b.condition_text ? 'may run' : 'will run';
                parts.push(b.when + (b.when === 'async' ? '' : ' ' + b.order) + ' ' + (b.name || '(unnamed)') + ' (' + lk + ')');
            }
            text += ' \u00b7 BRs (not analysed): ' + parts.join(', ') + (brs.length > cap ? ', +' + (brs.length - cap) + ' more' : '');
        }
        if (!suppressed && hiddenBrs > 0) text += ' \u00b7 +' + hiddenBrs + ' Business Rules not visible to you';
        this._announce(st, 'trigger', operation, text);
    },

    _jumpLogLine: function (j) {
        var kind = j.getValue('kind') || '';
        var fromFn = j.from_node.nil() ? '' : String(j.from_node.function_name || '');
        var to = '(not resolved)';
        if (!j.to_node.nil()) {
            var toName = String(j.to_node.artefact_name || '');
            var toFn = String(j.to_node.function_name || '');
            to = kind === 'internal' ? this._fnLabel(toFn) : toName + (toFn && toName.indexOf(toFn) === -1 ? '.' + this._fnLabel(toFn) : '');
        }
        var decision = j.getValue('decision') || '';
        return 'Jump ' + j.getValue('sequence') + ' \u00b7 ' + kind + ' \u00b7 ' + (fromFn ? this._fnLabel(fromFn) + ' ' : '') + 'L' +
            (j.getValue('line') || 0) + ' \u2192 ' + to + ' [' + (j.getValue('status') || '') +
            (decision && decision !== 'auto' ? ', ' + decision : '') + ']';
    },

    _ruleIdFromProblem: function (problem) {
        for (var id in this.RULES) {
            if (this.RULES.hasOwnProperty(id) && this.RULES[id].problem === problem) return id;
        }
        return '';
    },

    _count: function (table, query) {
        var ga = new GlideAggregate(table);
        ga.addEncodedQuery(query);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    },

    _bool: function (v) {
        return v === true || v === '1' || v === 'true';
    },

    _parseJson: function (text) {
        if (!text) return null;
        try {
            return JSON.parse(String(text));
        } catch (e) {
            return null;
        }
    },

    _hardStop: function (st, reason, value, limit) {
        st.truncated = reason;
        this._announce(st, 'stop', reason, '\u26d4 stop \u00b7 ' + reason + ' reached (' + value + ' / ' + limit + ') \u2014 results are truncated');
        this.rulebook.logInteraction(
            st.reqId,
            'hard_stop',
            's5_analysis',
            'R7',
            { limit: reason, value: value, ceiling: limit, run: st.runId },
            'Analysis stopped: ' + reason + ' reached (' + value + ' / ' + limit + '). Results are truncated.'
        );
    },

    _finish: function (st) {
        // Jumps whose target was never analysed (truncation) are marked skipped (T10: one set-based write)
        var neverAnalysed = [];
        for (var key in st.keys) {
            if (!st.keys.hasOwnProperty(key)) continue;
            var entry = st.keys[key];
            if (entry.nodeId) continue;
            for (var i = 0; i < entry.waiting.length; i++) neverAnalysed.push(entry.waiting[i]);
        }
        this._updateJumps(st, neverAnalysed, { status: 'skipped' });
        // O3: leaf jumps (boundary / unresolved / external / no_access) are recorded, not followed.
        // No pending Step-through decision can exist here, so every remaining pending_user jump is skipped.
        this._skipPendingJumps(st);

        // user_stop or any user skip -> partial; budget hard stop -> truncated
        var status = st.truncated === 'user_stop' ? 'partial' : st.truncated ? 'truncated' : st.hadSkip ? 'partial' : 'complete';
        var reqStatus = status === 'complete' ? 'completed' : status;
        var seconds = Math.floor(this._workMs(st) / 1000);
        var run = new GlideRecord(this.T.RUN);
        if (run.get(st.runId)) {
            run.setValue('status', status);
            run.setValue('phase', 'finalising');
            if (st.truncated) run.setValue('truncated_reason', st.truncated);
            if (run.getValue('pending_decision')) run.setValue('pending_decision', '');
            if (run.getValue('crawl_state')) run.setValue('crawl_state', '');
            run.setValue('announcement_cursor', st.annSeq);
            run.setValue('ended_at', new GlideDateTime().getValue());
            run.setValue('working_seconds', seconds);
            run.setValue('node_count', st.nodeCount);
            run.setValue('jump_count', st.jumpSeq);
            run.setValue('trigger_count', st.triggerCount);
            run.setValue('progress', st.nodeCount + ' nodes');
            run.update();
        }
        st.status = status;
        st.reqStatus = reqStatus;

        // Normal update so the state sync BR maps the status to the task state
        var req = new GlideRecord(this.T.REQUEST);
        if (req.get(st.reqId)) {
            req.setValue('findings_high', st.findings.high);
            req.setValue('findings_medium', st.findings.medium);
            req.setValue('findings_low', st.findings.low);
            req.setValue('latest_run', st.runId);
            req.setValue('analysis_status', reqStatus);
            this._saveRequest(req);
        }

        // Part D: baseline diff (only when the request has a baseline) and team decisions, before the
        // report so that report v1 includes them. Never breaks the run.
        this._applyBaseline(st, req && req.isValidRecord() ? String(req.getValue('baseline_run') || '') : '');

        // Report: a new frozen version when the run reaches a final state (start, resume, user stop).
        // Must never break the analysis: any failure is logged and ignored.
        this._generateReport(st);
    },

    /** Part D: CGHPBaseline.compare (baseline set) + applyDecisions (always) for a finished run. Never throws. */
    _applyBaseline: function (st, baselineRun) {
        try {
            if (!st || !st.reqId) return;
            if (['complete', 'partial', 'truncated'].indexOf(st.status) === -1) return;
            var bl = new CGHPBaseline();
            if (baselineRun) bl.compare(st.reqId);
            bl.applyDecisions(st.reqId);
        } catch (e) {
            try {
                gs.error('Code Graph Health Scan baseline step failed (request ' + st.reqId + '): ' + String(e));
            } catch (ignoreLog) {
                // logging must not break the analysis
            }
        }
    },

    /** Generates the frozen report of a finished run; sets st.report = {report_sys_id, version} when ok. Never throws. */
    _generateReport: function (st) {
        try {
            if (!st || !st.reqId) return;
            if (['complete', 'partial', 'truncated'].indexOf(st.status) === -1) return;
            var rep = new CGHPReportBuilder().generate(st.reqId, 'Analysis finished');
            if (rep && rep.ok && rep.data) {
                st.report = { report_sys_id: rep.data.report_sys_id, version: rep.data.version };
            }
        } catch (e) {
            try {
                gs.error(String(e));
            } catch (ignoreLog) {
                // logging must not break the analysis
            }
        }
    },

    /**
     * T5: engine failure - run 'stopped', request 'partial' (never left 'running'), hard_stop
     * interaction (rule ENGINE). Details go to the system log only; callers return INTERNAL_ERROR.
     */
    _markFailed: function (st, err) {
        try {
            gs.error(
                'Code Graph Health Scan engine error (request ' + (st && st.reqId ? st.reqId : '?') +
                    ', run ' + (st && st.runId ? st.runId : '-') + '): ' + err
            );
        } catch (ignoreLog) {
            // logging must not break the error path
        }
        if (!st) return;
        try {
            if (st.runId) {
                this._updateRecord(this.T.RUN, st.runId, {
                    status: 'stopped',
                    phase: 'finalising',
                    ended_at: new GlideDateTime().getValue(),
                    progress: 'Stopped by an internal error (details in the system log).',
                    node_count: st.nodeCount,
                    jump_count: st.jumpSeq,
                    trigger_count: st.triggerCount,
                });
                this._skipPendingJumps(st);
            }
        } catch (ignoreRun) {
            // never throw from the error path
        }
        try {
            if (!st.reqId) return;
            var req = new GlideRecord(this.T.REQUEST);
            if (req.get(st.reqId)) {
                var cur = req.getValue('analysis_status');
                if (cur === 'running' || cur === 'awaiting_user') {
                    req.setValue('findings_high', st.findings.high);
                    req.setValue('findings_medium', st.findings.medium);
                    req.setValue('findings_low', st.findings.low);
                    if (st.runId) req.setValue('latest_run', st.runId);
                    req.setValue('analysis_status', 'partial');
                    this._saveRequest(req);
                }
            }
            st.status = 'stopped';
            st.reqStatus = 'partial';
            this.rulebook.logInteraction(
                st.reqId,
                'hard_stop',
                's5_analysis',
                'ENGINE',
                { error: String(err).substring(0, 1000), run: st.runId || '' },
                'The analysis stopped because of an internal error. Results are partial.'
            );
        } catch (ignoreReq) {
            // never throw from the error path
        }
    },

    _runData: function (st) {
        return {
            run_sys_id: st.runId,
            run_number: st.runNumber,
            status: st.status || (st.truncated ? 'truncated' : 'complete'),
            truncated_reason: st.truncated || '',
            counts: {
                nodes: st.nodeCount,
                jumps: st.jumpSeq,
                triggers: st.triggerCount,
                triggered_brs: st.trigBrCount,
                findings_by_severity: {
                    high: st.findings.high,
                    medium: st.findings.medium,
                    low: st.findings.low,
                    info: st.findings.info,
                },
            },
        };
    },

    /* ================================================================ crawl */

    _key: function (item) {
        return [item.table, item.id, item.fn, item.field].join('|');
    },

    /** Add to the worklist unless already known. @returns {{revisit: boolean, entry: Object}} */
    _enqueue: function (st, item) {
        var key = this._key(item);
        if (st.keys.hasOwnProperty(key)) return { revisit: true, entry: st.keys[key] };
        var entry = { nodeId: '', waiting: [] };
        st.keys[key] = entry;
        st.queue.push(item);
        return { revisit: false, entry: entry };
    },

    /** Analyse one worklist item: node, triggers, rules, references. */
    _analyse: function (st, item) {
        var meta = this._artMeta(st, item.table, item.id);
        if (!meta) {
            var missing = this._itemNode(st, item, {
                artefact_table: item.table,
                artefact: item.id,
                artefact_name: '(missing) ' + item.id,
                function_name: item.fn,
                field_name: item.field,
                node_type: 'unresolved',
                depth: item.depth,
            });
            this._bindNode(st, item, missing);
            return;
        }
        // S1: the running user must be able to read the artefact and the analysed field. Metadata
        // (name / scope / updated_on / collection) stays on the plain record; script text comes
        // only from the secure record.
        var sec = this._secureRead(st, item.table, item.id, item.field);
        if (!sec.readable) {
            var hidden = this._itemNode(st, item, {
                artefact_table: item.table,
                artefact: item.id,
                artefact_name: String(meta.rawName || item.id).substring(0, 200),
                function_name: item.fn,
                field_name: item.field,
                node_type: 'no_access',
                scope: meta.info.scope,
                depth: item.depth,
            });
            this._bindNode(st, item, hidden);
            this._announce(st, 'note', 'no_access', '\u26d4 no access \u00b7 ' + String(meta.rawName || item.id) + ' \u2014 not analysed');
            return;
        }
        var base = meta.info;
        st.cur = { fn: item.fn, name: base.name, scope: base.scope };
        var script = sec.script;
        var ir = this._ir(st, item.table, item.id, item.field, script, item.language);
        var range = this.parser.sliceFor(ir, item.fn);

        if (!range) {
            // Function not found in the artefact: unresolved, nothing to analyse
            var unres = this._itemNode(st, item, this._nodeFields(item, base, 'unresolved', null, ''));
            this._bindNode(st, item, unres);
            return;
        }

        var nodeId = this._itemNode(
            st,
            item,
            this._nodeFields(item, base, 'analysed', range, this.parser.fingerprint(this.parser.sliceText(ir, range)))
        );
        this._bindNode(st, item, nodeId);
        st.analysedCount++; // O1

        // T7: exclusive slice - code of nested IR functions belongs to those functions only
        var slice = {
            db_ops: this._exclusiveItems(ir, item, range, this.parser.filterToRange(ir.db_ops, range)),
            references: this._exclusiveItems(ir, item, range, this.parser.filterToRange(ir.references, range)),
            patterns: this._exclusiveItems(ir, item, range, this.parser.filterToRange(ir.patterns, range)),
        };
        var triggers = this._detectTriggers(st, item, base, ir, slice.db_ops, nodeId);
        var worst = this._applyRules(st, item, ir, slice, nodeId, triggers);
        if (worst) this._updateRecord(this.T.NODE, nodeId, { worst_severity: worst });
        this._resolveReferences(st, item, base, ir, slice.references, nodeId);
    },

    _nodeFields: function (item, base, nodeType, range, fingerprint) {
        var f = {
            artefact_table: item.table,
            artefact: item.id,
            artefact_name: base.name,
            function_name: item.fn,
            field_name: item.field,
            node_type: nodeType,
            scope: base.scope,
            depth: item.depth,
            artefact_updated_on: base.updated_on,
        };
        if (range) {
            f.line_start = range.line_start;
            f.line_end = range.line_end;
        }
        if (fingerprint) f.code_fingerprint = fingerprint;
        return f;
    },

    /**
     * T10: per-run cache of the plain artefact metadata read (one get per artefact, not per function).
     * @returns {{rawName: string, info: Object}|null} null when the record does not exist
     */
    _artMeta: function (st, table, id) {
        var key = table + '|' + id;
        if (st.artCache.hasOwnProperty(key)) return st.artCache[key];
        var art = new GlideRecord(table);
        var meta = null;
        if (art.get(id)) meta = { rawName: String(art.getValue('name') || ''), info: this._artefactInfo(art, table) };
        st.artCache[key] = meta;
        return meta;
    },

    /**
     * S1 + T10: per-run cache of the secure read of an artefact field. readable = the running user
     * can read the record and the field; script comes only from the secure record.
     * @returns {{readable: boolean, script: string}}
     */
    _secureRead: function (st, table, id, field) {
        var key = table + '|' + id + '|' + field;
        if (st.secureCache.hasOwnProperty(key)) return st.secureCache[key];
        var secure = new GlideRecordSecure(table);
        var readable = !!secure.get(id);
        var valid = readable && secure.isValidField(field);
        if (valid && !secure[field].canRead()) readable = false;
        var res = { readable: readable, script: readable && valid ? String(secure.getValue(field) || '') : '' };
        st.secureCache[key] = res;
        return res;
    },

    _artefactInfo: function (art, table) {
        return {
            name: String(art.getValue('name') || art.getDisplayValue() || art.getUniqueValue()),
            scope: String(art.getValue('sys_scope') || ''),
            updated_on: art.getValue('sys_updated_on') || '',
            // O4: table that `current` refers to (sysevent_script_action / others: none)
            collection:
                table === this.A.business_rule
                    ? String(art.getValue('collection') || '')
                    : table === this.A.ui_action || table === this.A.client_script
                      ? String(art.getValue('table') || '')
                      : '',
        };
    },

    /** Parse once per artefact field per run. */
    _ir: function (st, table, id, field, script, language) {
        var key = table + '|' + id + '|' + field;
        if (!st.irCache[key]) st.irCache[key] = this.parser.parse(script, language);
        return st.irCache[key];
    },

    _createNode: function (st, fields) {
        fields.run = st.runId;
        st.nodeCount++;
        return this._insertRecord(this.T.NODE, fields);
    },

    /** Attach the created node to the worklist key and patch jumps waiting for it. */
    _bindNode: function (st, item, nodeId) {
        var entry = st.keys[this._key(item)];
        if (!entry) return;
        entry.nodeId = nodeId;
        this._updateJumps(st, entry.waiting, { to_node: nodeId }); // T10: one set-based write
        entry.waiting = [];
    },

    _createJump: function (st, j) {
        st.jumpSeq++;
        return this._insertRecord(this.T.JUMP, {
            run: st.runId,
            sequence: st.jumpSeq,
            kind: j.kind,
            from_node: j.from || '',
            to_node: j.to || '',
            call_expression: String(j.expression || '').substring(0, 1000),
            line: j.line || 0,
            link_type: j.link_type || 'direct',
            reachability: 'definite',
            mode_at_jump: st.mode,
            decision: j.hasOwnProperty('decision') ? j.decision : 'auto',
            status: j.status || 'analysed',
        });
    },

    /**
     * Jump to a crawlable target (enqueue or revisit). With a group (step-through cross jump) a new
     * target is not enqueued: the jump is created pending_user and collected into the group.
     */
    _jumpToItem: function (st, fromNodeId, ref, target, kindIfNew, linkType, group) {
        var key = this._key(target);
        var toName = kindIfNew === 'internal' ? '' : (target.name || '?') + '.';
        if (group && kindIfNew === 'cross' && !st.keys.hasOwnProperty(key)) {
            var pendingEntry = { nodeId: '', waiting: [] };
            st.keys[key] = pendingEntry;
            var pendingId = this._createJump(st, {
                kind: 'cross',
                from: fromNodeId,
                to: '',
                expression: ref.expression,
                line: ref.line,
                link_type: linkType,
                status: 'pending_user',
                decision: '',
            });
            pendingEntry.waiting.push(pendingId);
            group.items.push({ target: target, jumpId: pendingId, sequence: st.jumpSeq });
            this._announce(st, 'jump', 'cross', 'Jump ' + st.jumpSeq + ' \u00b7 cross \u00b7 ' + this._fromText(st, ref.line) + ' \u2192 ' +
                toName + this._fnLabel(target.fn) + ' \u00b7 awaiting your decision', ref.expression || '');
            return;
        }
        var r = this._enqueue(st, target);
        var to = r.entry.nodeId || '';
        var kind = r.revisit ? 'revisit' : kindIfNew;
        var jumpId = this._createJump(st, {
            kind: kind,
            from: fromNodeId,
            to: to,
            expression: ref.expression,
            line: ref.line,
            link_type: linkType,
            status: 'analysed',
        });
        if (!to) r.entry.waiting.push(jumpId);
        this._announce(st, 'jump', kind, 'Jump ' + st.jumpSeq + ' \u00b7 ' + kind + ' \u00b7 ' + this._fromText(st, ref.line) + ' \u2192 ' +
            toName + this._fnLabel(target.fn) + (r.revisit ? ' (already visited)' : ''), ref.expression || '');
    },

    _newGroup: function () {
        return { items: [] };
    },

    /** Queue a collected cross-jump group as one deferred worklist entry (one pause per call expression). */
    _pushGroup: function (st, group, ref, toName, preferredFn) {
        if (!group || !group.items.length) return;
        var main = group.items[group.items.length - 1];
        for (var i = 0; i < group.items.length; i++) {
            if (preferredFn && group.items[i].target.fn === preferredFn) main = group.items[i];
        }
        var targets = [];
        var jumpIds = [];
        for (var k = 0; k < group.items.length; k++) {
            targets.push(group.items[k].target);
            jumpIds.push(group.items[k].jumpId);
        }
        st.queue.push({
            deferred: true,
            targets: targets,
            jumpIds: jumpIds,
            mainJumpId: main.jumpId,
            sequence: main.sequence,
            from: {
                artefact_name: st.cur ? st.cur.name : '',
                'function': st.cur ? st.cur.fn : '',
                line: ref.line || 0,
            },
            to: { artefact_name: toName || '', 'function': main.target.fn },
            call_expression: String(ref.expression || '').substring(0, 500),
            depth: main.target.depth,
        });
    },

    /** Jump to a node that is never crawled (boundary / unresolved / no_access / external). */
    _jumpToLeaf: function (st, fromNodeId, ref, leafKey, nodeFields, jumpKind, linkType, status, ext) {
        // R6: a leaf converted by an add / assert decision is a crawled item now - later references revisit it
        var redirect = st.extRedirect ? st.extRedirect[leafKey] : null;
        if (redirect && st.keys.hasOwnProperty(redirect)) {
            var entry = st.keys[redirect];
            var revisitId = this._createJump(st, {
                kind: 'revisit',
                from: fromNodeId,
                to: entry.nodeId || '',
                expression: ref.expression,
                line: ref.line,
                link_type: linkType,
                status: 'analysed',
            });
            if (!entry.nodeId) entry.waiting.push(revisitId);
            this._announce(st, 'jump', 'revisit', 'Jump ' + st.jumpSeq + ' \u00b7 revisit \u00b7 ' + this._fromText(st, ref.line) +
                ' \u2192 ' + String(nodeFields.artefact_name || '') + ' (already added)', ref.expression || '');
            return;
        }
        var nodeId = st.extraNodes[leafKey];
        var created = false;
        if (!nodeId) {
            nodeId = this._createNode(st, nodeFields);
            st.extraNodes[leafKey] = nodeId;
            created = true;
        }
        var jumpId = this._createJump(st, {
            kind: jumpKind,
            from: fromNodeId,
            to: nodeId,
            expression: ref.expression,
            line: ref.line,
            link_type: linkType,
            status: status,
        });
        this._announceLeaf(st, ref, nodeFields);
        if (created && ext) this._offerExtension(st, leafKey, nodeId, jumpId, nodeFields, ref, ext);
    },

    _announceLeaf: function (st, ref, f) {
        var type = f.node_type;
        var name = String(f.artefact_name || '');
        var fn = f.function_name && f.function_name !== '__body__' && name.indexOf(f.function_name) === -1 ? '.' + f.function_name : '';
        var text;
        if (type === 'boundary') text = '\u26d4 boundary \u00b7 ' + name + fn + ' \u2014 not analysed';
        else if (type === 'no_access') text = '\u26d4 no access \u00b7 ' + name + fn + ' \u2014 not analysed';
        else if (type === 'external') text = '\u2197 external \u00b7 ' + name + ' \u2014 not followed';
        else text = '? unresolved \u00b7 ' + (this._isIdent(name + fn) ? name + fn : 'dynamic call ' + this._fromText(st, ref.line)) + ' \u2014 not followed';
        // T6: the raw call expression never goes into the text, only into `code`
        this._announce(st, 'note', type, text, ref.expression || '');
    },

    _unresolved: function (st, item, fromNodeId, ref, name, fn, leafKey) {
        this._jumpToLeaf(
            st,
            fromNodeId,
            ref,
            leafKey,
            {
                artefact_name: String(name || ref.expression || 'unresolved').substring(0, 200),
                function_name: fn || '',
                node_type: 'unresolved',
                depth: item.depth + 1,
            },
            'unresolved',
            'direct',
            'pending_user',
            { kind: 'unresolved' }
        );
    },

    /* ================================================================ reference resolution */

    _resolveReferences: function (st, item, base, ir, refs, nodeId) {
        for (var i = 0; i < refs.length; i++) {
            var ref = refs[i];
            switch (ref.kind) {
                case 'this_call':
                case 'local_call':
                    if (this.parser.hasFunction(ir, ref.method_name)) {
                        this._jumpToItem(
                            st,
                            nodeId,
                            ref,
                            { table: item.table, id: item.id, field: item.field, fn: ref.method_name, language: item.language, depth: item.depth + 1 },
                            'internal',
                            'direct'
                        );
                    } else {
                        this._unresolved(st, item, nodeId, ref, base.name + '.' + ref.method_name, ref.method_name,
                            'unresolved|' + item.id + '|' + ref.method_name);
                    }
                    break;
                case 'si_new':
                case 'si_static':
                case 'include':
                    this._resolveScriptInclude(st, item, base, ref, nodeId, false);
                    break;
                case 'glide_ajax':
                    this._resolveScriptInclude(st, item, base, ref, nodeId, true);
                    break;
                case 'event_queue':
                    this._resolveEvent(st, item, ref, nodeId);
                    break;
                case 'rest_message':
                    this._jumpToLeaf(
                        st,
                        nodeId,
                        ref,
                        'external|' + ref.target_name,
                        {
                            artefact_name: ('REST: ' + (ref.target_name || '(dynamic)')).substring(0, 200),
                            function_name: ref.method_name,
                            node_type: 'external',
                            depth: item.depth + 1,
                        },
                        'boundary',
                        'rest',
                        'skipped'
                    );
                    break;
                case 'dynamic':
                    this._unresolved(st, item, nodeId, ref, ref.expression, '', 'dynamic|' + item.id + '|' + ref.pos);
                    break;
            }
        }
    },

    _resolveScriptInclude: function (st, item, base, ref, nodeId, ajax) {
        var linkType = ajax ? 'ajax' : ref.kind === 'include' ? 'include' : 'direct';
        var si = this._findScriptInclude(st, ref.target_name, base.scope, ajax);
        var leafBase = ref.target_name + '|' + (ref.method_name || '');

        if (!si) {
            this._unresolved(st, item, nodeId, ref, ref.target_name, ref.method_name, 'unresolved|si|' + leafBase);
            return;
        }
        // Out of the request's application: boundary, not crawled
        if (si.scope !== st.appId) {
            this._jumpToLeaf(st, nodeId, ref, 'boundary|' + si.sys_id + '|' + (ref.method_name || ''), {
                artefact_table: this.A.script_include,
                artefact: si.sys_id,
                artefact_name: si.name,
                function_name: ref.method_name || '__body__',
                field_name: 'script',
                node_type: 'boundary',
                scope: si.scope,
                depth: item.depth + 1,
            }, 'boundary', linkType, 'pending_user', {
                // R6: boundary extension candidate (add analyses the referenced function)
                kind: 'boundary',
                item: {
                    table: this.A.script_include,
                    id: si.sys_id,
                    field: 'script',
                    fn: ref.method_name || '__body__',
                    language: 'server',
                    depth: item.depth + 1,
                    name: si.name,
                },
            });
            return;
        }
        // S1: the running user must be able to read it (record and script field); the script text
        // comes only from the secure record, never from the plain lookup.
        var siTable = this.A.script_include;
        var siRead = this._secureRead(st, siTable, si.sys_id, 'script');
        if (!siRead.readable) {
            this._jumpToLeaf(st, nodeId, ref, 'no_access|' + si.sys_id, {
                artefact_table: this.A.script_include,
                artefact: si.sys_id,
                artefact_name: si.name,
                function_name: ref.method_name || '__body__',
                field_name: 'script',
                node_type: 'no_access',
                scope: si.scope,
                depth: item.depth + 1,
            }, 'boundary', linkType, 'pending_user');
            return;
        }

        var targetIr = this._ir(st, siTable, si.sys_id, 'script', siRead.script, 'server');
        var fns = [];
        if (ref.kind === 'si_new') {
            if (this.parser.hasFunction(targetIr, 'initialize')) fns.push('initialize');
            if (ref.method_name) fns.push(ref.method_name);
            if (fns.length === 0) fns.push('__body__');
        } else if (ref.kind === 'include') {
            fns.push('__body__');
        } else {
            fns.push(ref.method_name || '__body__');
        }

        var kind = si.sys_id === item.id && item.table === this.A.script_include ? 'internal' : 'cross';
        // Step-through: one pause per call expression (e.g. initialize + method of one `new X().m()`)
        var group = kind === 'cross' && st.pauseEnabled ? this._newGroup() : null;
        for (var i = 0; i < fns.length; i++) {
            var fn = fns[i];
            if (fn !== '__body__' && !this.parser.hasFunction(targetIr, fn)) {
                this._unresolved(st, item, nodeId, ref, si.name + '.' + fn, fn, 'unresolved|' + si.sys_id + '|' + fn);
                continue;
            }
            this._jumpToItem(
                st,
                nodeId,
                ref,
                { table: this.A.script_include, id: si.sys_id, field: 'script', fn: fn, language: 'server', depth: item.depth + 1, name: si.name },
                kind,
                linkType,
                group
            );
        }
        if (group) this._pushGroup(st, group, ref, si.name, ref.method_name || '');
    },

    _resolveEvent: function (st, item, ref, nodeId) {
        if (!ref.target_name) return;
        var sa = new GlideRecord(this.A.script_action);
        sa.addQuery('active', true);
        sa.addQuery('event_name', ref.target_name);
        sa.query();
        while (sa.next()) {
            var scope = String(sa.getValue('sys_scope') || '');
            if (scope === st.appId) {
                var saName = sa.getValue('name') || ref.target_name;
                // S1: in-scope script action must be readable (record and script) by the running user
                if (!this._secureRead(st, this.A.script_action, sa.getUniqueValue(), 'script').readable) {
                    this._jumpToLeaf(st, nodeId, ref, 'no_access|' + sa.getUniqueValue(), {
                        artefact_table: this.A.script_action,
                        artefact: sa.getUniqueValue(),
                        artefact_name: saName,
                        function_name: '__body__',
                        field_name: 'script',
                        node_type: 'no_access',
                        scope: scope,
                        depth: item.depth + 1,
                    }, 'boundary', 'event', 'pending_user');
                    continue;
                }
                var group = st.pauseEnabled ? this._newGroup() : null;
                this._jumpToItem(
                    st,
                    nodeId,
                    ref,
                    { table: this.A.script_action, id: sa.getUniqueValue(), field: 'script', fn: '__body__', language: 'server', depth: item.depth + 1, name: saName },
                    'cross',
                    'event',
                    group
                );
                if (group) this._pushGroup(st, group, ref, saName, '__body__');
            } else {
                this._jumpToLeaf(st, nodeId, ref, 'boundary|' + sa.getUniqueValue(), {
                    artefact_table: this.A.script_action,
                    artefact: sa.getUniqueValue(),
                    artefact_name: sa.getValue('name') || ref.target_name,
                    function_name: '__body__',
                    field_name: 'script',
                    node_type: 'boundary',
                    scope: scope,
                    depth: item.depth + 1,
                }, 'boundary', 'event', 'pending_user', {
                    // R6: boundary extension candidate (out-of-scope script action)
                    kind: 'boundary',
                    item: {
                        table: this.A.script_action,
                        id: sa.getUniqueValue(),
                        field: 'script',
                        fn: '__body__',
                        language: 'server',
                        depth: item.depth + 1,
                        name: sa.getValue('name') || ref.target_name,
                    },
                });
            }
        }
    },

    /**
     * Active Script Include by api_name (scoped name) or name; unqualified names resolve
     * caller scope first, then global, then any scope.
     * Plain lookup to FIND the record only (metadata); the script is read later with GlideRecordSecure (S1).
     * @returns {{sys_id, name, api_name, scope}|null}
     */
    _findScriptInclude: function (st, targetName, callerScopeId, clientCallableOnly) {
        var name = String(targetName || '').replace(/\s+/g, '');
        if (!name) return null;
        var cacheKey = name + '|' + callerScopeId + '|' + (clientCallableOnly ? 'ajax' : '');
        if (st.siCache.hasOwnProperty(cacheKey)) return st.siCache[cacheKey];

        var candidates = [];
        if (name.indexOf('.') > 0) {
            candidates.push({ field: 'api_name', value: name });
        } else {
            var scopeName = this._scopeName(st, callerScopeId);
            if (scopeName && scopeName !== 'global') candidates.push({ field: 'api_name', value: scopeName + '.' + name });
            candidates.push({ field: 'api_name', value: 'global.' + name });
            candidates.push({ field: 'name', value: name });
        }
        var found = null;
        for (var i = 0; i < candidates.length && !found; i++) {
            var gr = new GlideRecord(this.A.script_include);
            gr.addQuery('active', true);
            gr.addQuery(candidates[i].field, candidates[i].value);
            if (clientCallableOnly) gr.addQuery('client_callable', true);
            gr.setLimit(1);
            gr.query();
            if (gr.next()) {
                found = {
                    sys_id: gr.getUniqueValue(),
                    name: gr.getValue('name'),
                    api_name: gr.getValue('api_name'),
                    scope: String(gr.getValue('sys_scope') || ''),
                };
            }
        }
        st.siCache[cacheKey] = found;
        return found;
    },

    _scopeName: function (st, scopeId) {
        if (!scopeId) return '';
        if (st.scopeNameCache.hasOwnProperty(scopeId)) return st.scopeNameCache[scopeId];
        var sc = new GlideRecord('sys_scope');
        var name = sc.get(scopeId) ? String(sc.getValue('scope') || '') : '';
        st.scopeNameCache[scopeId] = name;
        return name;
    },

    /* ================================================================ triggers (R5: metadata only) */

    /** @returns {Object} op.pos -> {id, table, sync, async, suppressed} */
    _detectTriggers: function (st, item, base, ir, ops, nodeId) {
        var byPos = {};
        for (var i = 0; i < ops.length; i++) {
            var op = ops[i];
            var operation = this.TRIGGER_OPS[op.op];
            if (!operation) continue;
            // O4: `current` -> the artefact's table (BR collection, UI action / client script table);
            // other variables only by their literal table name. Unknown stays '' (recorded, no BRs listed).
            var table = (op.var === 'current' ? base.collection : op.table) || '';

            // T7: one trigger point per (node, line, operation, table) in a run
            var trigKey = this._triggerKey(nodeId, op.line, operation, table);
            if (st.triggerKeys.hasOwnProperty(trigKey)) {
                byPos[op.pos] = st.triggerKeys[trigKey];
                continue;
            }

            var decl = op.var_index >= 0 ? ir.glide_vars[op.var_index] : null;
            var suppressed = false;
            if (operation !== 'query' && decl) {
                for (var w = 0; w < decl.set_workflow_false_pos.length; w++) {
                    if (decl.set_workflow_false_pos[w] < op.pos) suppressed = true;
                }
            }

            if (!table) {
                var unknownId = this._insertRecord(this.T.TRIGGER, {
                    run: st.runId,
                    node: nodeId,
                    line: op.line,
                    operation: operation,
                    in_loop: !!op.in_loop,
                    brs_suppressed: suppressed,
                    sync_br_count: 0,
                    async_br_count: 0,
                });
                st.triggerCount++;
                this._announce(
                    st,
                    'trigger',
                    operation,
                    '\u26a1 trigger \u00b7 ' + this._fnLabel(item.fn) + ' L' + op.line + ' ' + operation + '() on ' +
                        (op.var || '?') + ' \u00b7 table unknown \u2014 Business Rules not listed'
                );
                var unknownInfo = { id: unknownId, table: '', sync: 0, asyncCount: 0, suppressed: suppressed };
                st.triggerKeys[trigKey] = unknownInfo;
                byPos[op.pos] = unknownInfo;
                continue;
            }

            var tables = this._hierarchy(st, table);
            var brInfo = suppressed ? { list: [], hidden: 0 } : this._businessRules(st, tables, operation);
            var brs = brInfo.list;
            var sync = 0;
            var asyncCount = 0;
            for (var b = 0; b < brs.length; b++) {
                if (brs[b].when === 'async') asyncCount++;
                else if (brs[b].when === 'before' || brs[b].when === 'after') sync++;
            }
            var parents = [];
            for (var p = 0; p < tables.length; p++) if (tables[p] !== table) parents.push(tables[p]);

            var trigId = this._insertRecord(this.T.TRIGGER, {
                run: st.runId,
                node: nodeId,
                line: op.line,
                operation: operation,
                target_table: table,
                parent_tables: parents.join(',').substring(0, 1000),
                in_loop: !!op.in_loop,
                brs_suppressed: suppressed,
                sync_br_count: sync,
                async_br_count: asyncCount,
            });
            st.triggerCount++;

            for (b = 0; b < brs.length; b++) {
                this._insertRecord(this.T.TRIG_BR, {
                    trigger_point: trigId,
                    business_rule: brs[b].sys_id,
                    when_run: brs[b].when,
                    br_order: brs[b].order,
                    br_table: brs[b].collection,
                    condition_text: brs[b].condition_text,
                    likelihood: brs[b].condition_text ? 'may_run' : 'will_run',
                });
                st.trigBrCount++;
            }
            this._announceTrigger(st, item, op, operation, table, suppressed, brs, brInfo.hidden);
            var info = { id: trigId, table: table, sync: sync, asyncCount: asyncCount, suppressed: suppressed };
            st.triggerKeys[trigKey] = info;
            byPos[op.pos] = info;
        }
        return byPos;
    },

    /**
     * Active BRs for the tables and operation; reads metadata only, never the BR script (R5).
     * S1: only BRs the running user can read are listed (GlideRecordSecure); the others are only
     * counted (plain GlideAggregate, no field values) and reported as hidden.
     * @returns {{list: Array, hidden: number}} cached per table set + operation
     */
    _businessRules: function (st, tables, operation) {
        var cacheKey = tables.join(',') + '|' + operation;
        if (st.brCache.hasOwnProperty(cacheKey)) return st.brCache[cacheKey];
        var list = [];
        var actionField = this.ACTION_FIELD[operation];
        var gr = new GlideRecordSecure(this.A.business_rule);
        // addActiveQuery() is not allowed on GlideRecordSecure in scoped apps
        gr.addQuery('active', true);
        gr.addQuery('collection', 'IN', tables.join(','));
        gr.addQuery(actionField, true);
        if (operation !== 'query') gr.addQuery('when', '!=', 'display');
        gr.orderBy('order');
        gr.query();
        while (gr.next()) {
            var when = String(gr.getValue('when') || '');
            if (when.indexOf('async') === 0) when = 'async';
            var cond = (this._trim(gr.getValue('filter_condition')) + ' ' + this._trim(gr.getValue('condition'))).trim();
            list.push({
                sys_id: gr.getUniqueValue(),
                name: String(gr.getValue('name') || ''),
                when: when,
                order: parseInt(gr.getValue('order'), 10) || 0,
                collection: gr.getValue('collection'),
                condition_text: cond.substring(0, 1000),
            });
        }
        var ga = new GlideAggregate(this.A.business_rule);
        // scoped GlideAggregate has no addActiveQuery()
        ga.addQuery('active', true);
        ga.addQuery('collection', 'IN', tables.join(','));
        ga.addQuery(actionField, true);
        if (operation !== 'query') ga.addQuery('when', '!=', 'display');
        ga.addAggregate('COUNT');
        ga.query();
        var total = ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
        var result = { list: list, hidden: Math.max(0, total - list.length) };
        st.brCache[cacheKey] = result;
        return result;
    },

    _hierarchy: function (st, table) {
        if (!st.hierarchyCache[table]) st.hierarchyCache[table] = this.rulebook._tableHierarchy(table);
        return st.hierarchyCache[table];
    },

    /* ================================================================ rules (local, per slice) */

    /** @returns {string} worst severity on the node ('' if no finding) */
    _applyRules: function (st, item, ir, slice, nodeId, triggers) {
        var worst = '';
        var self = this;
        function add(ruleId, line, trig, impactExtra, confidence) {
            var sev = self._emitFinding(st, item, ir, nodeId, ruleId, line, trig, impactExtra, confidence);
            if (sev && (!worst || self.SEVERITIES.indexOf(sev) < self.SEVERITIES.indexOf(worst))) worst = sev;
        }

        for (var i = 0; i < slice.db_ops.length; i++) {
            var op = slice.db_ops[i];
            var trig = triggers[op.pos] || null;
            var decl = op.var_index >= 0 ? ir.glide_vars[op.var_index] : null;

            if ((op.op === 'query' || op.op === 'get') && op.in_loop) {
                add('PERF-QUERY-IN-LOOP', op.line, trig, '', 'certain');
            }
            if ((op.op === 'insert' || op.op === 'update' || op.op === 'delete') && op.in_loop && !(trig && trig.suppressed)) {
                var extra = trig && trig.table
                    ? ' On ' + trig.table + ' each iteration runs ' + trig.sync + ' synchronous Business Rule(s)' +
                      (trig.asyncCount ? ' and queues ' + trig.asyncCount + ' async Business Rule(s)' : '') + '.'
                    : '';
                add('PERF-DML-IN-LOOP', op.line, trig, extra, 'certain');
            }
            if (op.op === 'row_count') {
                add('PERF-ROWCOUNT', op.line, null, '', 'certain');
            }
            if (op.op === 'query' && decl && !decl.has_filter && !decl.has_limit) {
                add('PERF-UNBOUNDED', op.line, trig, '', 'likely');
            }
        }
        for (var p = 0; p < slice.patterns.length; p++) {
            var pat = slice.patterns[p];
            if (pat.kind === 'log_call' && pat.in_loop) add('PERF-LOG-HOTPATH', pat.line, null, '', 'certain');
            if (pat.kind === 'getxmlwait') add('PERF-GETXMLWAIT', pat.line, null, '', 'certain');
        }
        return worst;
    },

    _emitFinding: function (st, item, ir, nodeId, ruleId, line, trig, impactExtra, confidence) {
        var def = this.RULES[ruleId];
        var cat = this._catalogueRule(st, ruleId);
        if (cat && !cat.active) return ''; // rule switched off in the catalogue
        var severity = (cat && cat.default_severity) || def.severity;
        var snippet = this._redact(this.parser.lineText(ir, line)).substring(0, 1000);
        var findingKey = this._findingKey(ruleId, item.id, item.fn, snippet);
        if (st.findingKeys.hasOwnProperty(findingKey)) return severity; // T7: one finding per key per run
        st.findingKeys[findingKey] = true;

        this._insertRecord(this.T.FINDING, {
            run: st.runId,
            node: nodeId,
            trigger_point: trig ? trig.id : '',
            rule: cat ? cat.sys_id : '',
            severity: severity,
            line: line,
            snippet: snippet,
            problem: def.problem,
            impact: def.impact + (impactExtra || ''),
            improvement: (cat && cat.improvement_template) || def.improvement,
            suggested_code: def.suggested,
            confidence: confidence || 'certain',
            runtime_status: 'not_observed',
            finding_key: findingKey,
        });
        if (st.findings.hasOwnProperty(severity)) st.findings[severity]++;
        return severity;
    },

    _catalogueRule: function (st, ruleId) {
        if (!st.ruleCache) {
            st.ruleCache = {};
            var gr = new GlideRecord(this.T.RULE);
            gr.query();
            while (gr.next()) {
                st.ruleCache[gr.getValue('rule_id')] = {
                    sys_id: gr.getUniqueValue(),
                    active: gr.getValue('active') === '1' || gr.getValue('active') === 'true',
                    default_severity: gr.getValue('default_severity') || '',
                    improvement_template: gr.getValue('improvement_template') || '',
                };
            }
        }
        return st.ruleCache[ruleId] || null;
    },

    /** rule_id|artefact|function|normalised snippet (whitespace collapsed, lowercased, digits -> 0). */
    _findingKey: function (ruleId, artefactId, fn, snippet) {
        var norm = String(snippet || '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase()
            .replace(/[0-9]/g, '0')
            .substring(0, 200);
        return [ruleId, artefactId, fn, norm].join('|').substring(0, 200);
    },

    /**
     * T6 (R10 "code is data"): the single sanitiser for every analysed-code fragment that leaves the engine.
     * Strips block and line comments (simple, string-aware for quotes), collapses whitespace,
     * applies _redact and caps at 200 chars (+ ellipsis when cut).
     */
    _codeData: function (text) {
        var s = String(text || '');
        if (!s) return '';
        s = s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\*[\s\S]*$/, ' ');
        var lines = s.split(/\r?\n/);
        for (var i = 0; i < lines.length; i++) lines[i] = this._stripLineComment(lines[i]);
        s = lines.join(' ').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
        s = this._redact(s);
        if (s.length > 200) s = s.substring(0, 200) + '\u2026';
        return s;
    },

    /** Removes a trailing line comment outside of '...', "..." and `...` literals (prototype-level scanner). */
    _stripLineComment: function (line) {
        var q = '';
        for (var i = 0; i < line.length; i++) {
            var c = line.charAt(i);
            if (q) {
                if (c === '\\') i++;
                else if (c === q) q = '';
                continue;
            }
            if (c === '\'' || c === '"' || c === '`') q = c;
            else if (c === '/' && line.charAt(i + 1) === '/') return line.substring(0, i);
        }
        return line;
    },

    /** True for plain (dotted) identifiers, e.g. CGHPFixtureA.missing - safe to show as a name. */
    _isIdent: function (text) {
        return /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(String(text || ''));
    },

    /** Mask credential-like literals in snippets. */
    _redact: function (text) {
        return String(text || '').replace(
            /(password|passwd|pwd|secret|token|api[_-]?key)(\s*[:=]\s*)(['"])[^'"]+(['"])/gi,
            '$1$2$3\u2022\u2022\u2022$4'
        );
    },

    /* ================================================================ helpers */

    _insertRecord: function (table, fields) {
        var gr = new GlideRecord(table);
        gr.initialize();
        for (var f in fields) {
            if (!fields.hasOwnProperty(f)) continue;
            var v = fields[f];
            if (v === null || v === undefined || v === '') continue;
            gr.setValue(f, v);
        }
        return gr.insert() || '';
    },

    _updateRecord: function (table, sysId, fields) {
        if (!sysId) return;
        var gr = new GlideRecord(table);
        if (!gr.get(sysId)) return;
        for (var f in fields) {
            if (fields.hasOwnProperty(f)) gr.setValue(f, fields[f]);
        }
        gr.update();
    },

    _inc: function (obj, key) {
        obj[key] = (obj[key] || 0) + 1;
    },

    _env: function (ok, message, data) {
        return { ok: !!ok, message: message || '', data: data || {} };
    },

    _trim: function (v) {
        return v === null || v === undefined ? '' : String(v).trim();
    },

    type: 'CGHPEngine',
};

/** Static helper: CGHPEngine.describeRun(runSysId) */
CGHPEngine.describeRun = function (runSysId) {
    return new CGHPEngine().describeRun(runSysId);
};
