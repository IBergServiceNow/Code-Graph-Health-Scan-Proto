var CGHPReportBuilder = Class.create();
CGHPReportBuilder.prototype = {
    initialize: function () {
        this.engine = new CGHPEngine();
        this.rulebook = new CGHPRulebook();
        this.security = new CGHPSecurity();
    },

    APP_NAME: 'Code Graph Health Scan Proto 1',
    T: CGHPConstants.TABLES,

    /** Report sections in order: id -> title. */
    SECTIONS: [
        { id: 'cover', title: 'Cover' },
        { id: 'summary', title: 'Executive summary' },
        { id: 'improvements', title: 'Top improvements' },
        { id: 'graph', title: 'Code graph' },
        { id: 'artefacts', title: 'Analysis by artefact' },
        { id: 'triggers', title: 'Trigger points' },
        { id: 'not_followed', title: 'Not followed' },
        { id: 'runtime', title: 'Runtime evidence' },
        { id: 'comparison', title: 'Comparison with baseline' },
        { id: 'method', title: 'Method notes' },
    ],

    /** Part D: max removed (resolved / not compared) baseline findings listed in the comparison section. */
    REMOVED_CAP: 50,

    DIFF_LABELS: { 'new': 'new', resolved: 'resolved', changed: 'changed', unchanged: 'unchanged', not_compared: 'not compared' },

    FINAL_RUN_STATUSES: ['complete', 'partial', 'truncated'],
    NOT_FOLLOWED_TYPES: 'boundary,unresolved,external,skipped_by_user,no_access',
    NODE_CAP: 200,
    EDGE_CAP: 400,
    IMPROVEMENTS_CAP: 5,
    RUNTIME_CAP: 15,

    NOT_FINISHED: 'The analysis has not finished yet.',
    NOT_FOUND: 'Request not found.',
    REPORT_NOT_FOUND: 'Report not found.',
    GENERIC_ERROR: 'The report operation failed because of an internal error. Details were logged.',
    PDF_SKIPPED: 'PDF export is not available on this instance (details logged).',

    METRIC_LABELS: {
        hit_count: 'hits',
        avg_ms: 'avg ms',
        max_ms: 'max ms',
        br_count: 'BRs',
        br_time_ms: 'BR ms',
        sql_time_ms: 'SQL ms',
        error_count: 'errors',
    },

    /* ================================================================ public API */

    /**
     * Create a NEW frozen report version for the request's latest run.
     * @param {string} requestSysId
     * @param {string} [reason] why the report was generated (plain text, max 200 chars)
     * @returns {{ok, message, data}} data: report_sys_id, version, run_sys_id, number, sections
     */
    generate: function (requestSysId, reason) {
        try {
            var req = new GlideRecord(this.T.request);
            if (!requestSysId || !req.get(requestSysId)) return this._env(false, this.NOT_FOUND, {});
            if (!this.security.canSeeRequest(req)) return this._env(false, this.NOT_FOUND, {});

            var runId = String(req.getValue('latest_run') || '');
            var run = new GlideRecord(this.T.run);
            if (!runId || !run.get(runId)) return this._env(false, this.NOT_FINISHED, {});
            if (String(run.getValue('request') || '') !== req.getUniqueValue()) {
                return this._env(false, 'This analysis run does not belong to the request.', {});
            }
            if (this.FINAL_RUN_STATUSES.indexOf(String(run.getValue('status') || '')) === -1) {
                return this._env(false, this.NOT_FINISHED, { run_status: run.getValue('status') || '' });
            }

            var version = this._nextVersion(runId);
            var now = new GlideDateTime();
            var why = this._clean(reason, 200) || (version === 1 ? 'Initial report' : 'Regenerated');
            var data = this._collect(req, run, { version: version, reason: why, generated_on: now.getValue() });
            if (!data) return this._env(false, this.GENERIC_ERROR, {});

            var html = this.buildHtml(data);
            var gr = new GlideRecord(this.T.report);
            gr.initialize();
            gr.setValue('run', runId);
            gr.setValue('version', version);
            gr.setValue('status', 'draft');
            gr.setValue('variant', 'team');
            gr.setValue('content', html);
            gr.setValue('graph_snapshot', JSON.stringify(data.snapshot));
            gr.setValue('generated_on', now.getValue());
            var reportId = gr.insert();
            if (!reportId) throw new Error('Report insert failed for run ' + runId);

            // Freeze: separate update of the new record only; earlier versions are never touched.
            var fr = new GlideRecord(this.T.report);
            if (!fr.get(reportId)) throw new Error('Report ' + reportId + ' not found after insert');
            fr.setValue('status', 'frozen');
            fr.update();

            var number = req.getValue('number') || '';
            this.rulebook.logInteraction(
                req.getUniqueValue(),
                'export',
                's6_results',
                '',
                { action: 'report_generated', report: reportId, version: version, reason: why },
                'Report v' + version + ' generated.'
            );
            var names = [];
            for (var i = 0; i < this.SECTIONS.length; i++) names.push(this.SECTIONS[i].id);
            return this._env(true, 'Report v' + version + ' generated for ' + number + '.', {
                report_sys_id: reportId,
                version: version,
                run_sys_id: runId,
                number: number,
                sections: names,
            });
        } catch (e) {
            return this._fail('generate', e);
        }
    },

    /**
     * Build the Markdown export of a frozen report and attach it to the report record.
     * @param {string} reportSysId
     * @returns {{ok, message, data}} data: attachment_sys_id, file_name
     */
    exportMarkdown: function (reportSysId) {
        try {
            var ctx = this._reportContext(reportSysId);
            if (!ctx.ok) return this._env(false, ctx.message, {});
            var data = this._collect(ctx.req, ctx.run, ctx.meta);
            if (!data) return this._env(false, this.GENERIC_ERROR, {});
            var md = this.buildMarkdown(data);
            var fileName = this._fileBase(ctx) + '.md';
            var attId = new GlideSysAttachment().write(ctx.report, fileName, 'text/markdown', md);
            if (!attId) throw new Error('Markdown attachment write failed for report ' + reportSysId);
            attId = String(attId);
            this.rulebook.logInteraction(
                ctx.req.getUniqueValue(),
                'export',
                's6_results',
                '',
                { action: 'markdown', report: ctx.report.getUniqueValue(), attachment: attId },
                'Markdown export of report v' + ctx.meta.version + ' attached.'
            );
            return this._env(true, 'Markdown export attached: ' + fileName + '.', {
                attachment_sys_id: attId,
                file_name: fileName,
            });
        } catch (e) {
            return this._fail('exportMarkdown', e);
        }
    },

    /**
     * Convert the frozen report HTML to PDF (PDF Generation Utilities) and attach it to the report record.
     * When the API is missing or fails: ok false, data.skipped true.
     * @param {string} reportSysId
     * @returns {{ok, message, data}} data: attachment_sys_id, file_name | skipped
     */
    exportPdf: function (reportSysId) {
        var ctx;
        try {
            ctx = this._reportContext(reportSysId);
            if (!ctx.ok) return this._env(false, ctx.message, {});
        } catch (e0) {
            return this._fail('exportPdf', e0);
        }
        var base = this._fileBase(ctx);
        var fileName = base + '.pdf';
        var attId = '';
        try {
            var html = String(ctx.report.getValue('content') || '');
            if (!/^\s*<html/i.test(html)) {
                html = '<html><head><meta charset="utf-8"/><title>' + this._h(base) + '</title></head><body>' + html + '</body></html>';
            }
            var api = new sn_pdfgeneratorutils.PDFGenerationAPI();
            var res = api.convertToPDF(html, this.T.report, ctx.report.getUniqueValue(), base);
            var parsed = this._pdfResult(res);
            if (!parsed.ok) {
                gs.error('Code Graph Health Scan report exportPdf failed (report ' + reportSysId + '): ' + parsed.detail);
                this._tracePdfFailure(ctx, 'result', parsed.detail);
                return this._env(false, this.PDF_SKIPPED, { skipped: true });
            }
            attId = parsed.attachment || this._findAttachment(ctx.report.getUniqueValue(), fileName);
        } catch (e) {
            try {
                gs.error('Code Graph Health Scan report exportPdf unavailable (report ' + reportSysId + '): ' + String(e));
            } catch (ignoreLog) {
                // logging must not break the error path
            }
            this._tracePdfFailure(ctx, 'exception', e);
            return this._env(false, this.PDF_SKIPPED, { skipped: true });
        }
        try {
            this.rulebook.logInteraction(
                ctx.req.getUniqueValue(),
                'export',
                's6_results',
                '',
                { action: 'pdf', report: ctx.report.getUniqueValue(), attachment: attId },
                'PDF export of report v' + ctx.meta.version + ' attached.'
            );
        } catch (e2) {
            gs.error('Code Graph Health Scan report exportPdf log error: ' + String(e2));
        }
        return this._env(true, 'PDF export attached: ' + fileName + '.', { attachment_sys_id: attId, file_name: fileName });
    },

    /**
     * Latest frozen report of the request's latest run with its attachments.
     * @param {string} requestSysId
     * @returns {{ok, message, data}} data: report_sys_id, version, generated_on, attachments[]
     */
    getLatest: function (requestSysId) {
        try {
            var req = new GlideRecord(this.T.request);
            if (!requestSysId || !req.get(requestSysId)) return this._env(false, this.NOT_FOUND, {});
            if (!this.security.canSeeRequest(req)) return this._env(false, this.NOT_FOUND, {});
            var runId = String(req.getValue('latest_run') || '');
            if (!runId) return this._env(false, 'No report exists for the latest run yet.', {});
            var rp = new GlideRecord(this.T.report);
            rp.addQuery('run', runId);
            rp.addQuery('status', 'frozen');
            rp.orderByDesc('version');
            rp.setLimit(1);
            rp.query();
            if (!rp.next()) return this._env(false, 'No report exists for the latest run yet.', { run_sys_id: runId });
            var reportId = rp.getUniqueValue();
            var atts = [];
            var at = new GlideRecord('sys_attachment');
            at.addQuery('table_name', this.T.report);
            at.addQuery('table_sys_id', reportId);
            at.orderBy('sys_created_on');
            at.setLimit(50);
            at.query();
            while (at.next()) {
                atts.push({
                    file_name: at.getValue('file_name') || '',
                    sys_id: at.getUniqueValue(),
                    content_type: at.getValue('content_type') || '',
                });
            }
            var version = parseInt(rp.getValue('version'), 10) || 0;
            return this._env(true, 'Report v' + version + ' (' + atts.length + ' attachment(s)).', {
                report_sys_id: reportId,
                version: version,
                generated_on: rp.getValue('generated_on') || '',
                attachments: atts,
            });
        } catch (e) {
            return this._fail('getLatest', e);
        }
    },

    /* ================================================================ data collection */

    /**
     * Report data: engine getResults (reused) + what it lacks (cover metadata, entry points, per-artefact
     * node lists, graph nodes / edges, trigger BR counts, rule names, settings snapshot).
     * @returns {Object|null}
     */
    _collect: function (req, run, meta) {
        var runId = run.getUniqueValue();
        var res = this.engine.getResults(runId, req.getUniqueValue());
        if (!res || !res.ok) {
            gs.error('Code Graph Health Scan report: getResults failed for run ' + runId + ': ' + (res ? res.message : ''));
            return null;
        }
        var r = res.data;
        var settings = this._parseJson(run.getValue('settings_snapshot')) || {};
        var values = settings.values || {};
        var graph = this._graph(runId);
        var triggers = this._augmentTriggers(runId, r.trigger_points || []);
        var notFollowedTotal = this.engine._count(this.T.node, 'run=' + runId + '^node_typeIN' + this.NOT_FOLLOWED_TYPES);

        var m = {
            app_name: this.APP_NAME,
            request_number: req.getValue('number') || '',
            run_number: parseInt(run.getValue('run_number'), 10) || 0,
            run_sys_id: runId,
            application: req.getDisplayValue('application') || '',
            artefact_type: req.getDisplayValue('artefact_type') || req.getValue('artefact_type') || '',
            artefact_name: req.getDisplayValue('artefact') || r.artefact || '',
            entry_points: this._entryPoints(req.getUniqueValue()),
            mode: run.getDisplayValue('mode') || r.mode || '',
            status: run.getValue('status') || '',
            truncated_reason: run.getValue('truncated_reason') || '',
            generated_on: meta.generated_on || '',
            rulebook_version: run.getValue('rulebook_version') || settings.rulebook_version || '',
            log_window_start: run.getValue('log_window_start') || '',
            log_window_end: run.getValue('log_window_end') || '',
            version: meta.version,
            reason: meta.reason || '',
            diagram_url: this._diagramUrl(req.getUniqueValue(), runId),
            limits: {
                max_depth: values.max_depth,
                max_nodes: values.max_nodes,
                max_run_seconds: values.max_run_seconds,
                profile: settings.profile || values.profile || '',
            },
        };

        var snapshot = {
            run: runId,
            run_number: m.run_number,
            request: m.request_number,
            report_version: m.version,
            reason: m.reason,
            generated_on: m.generated_on,
            stats: {
                artefacts: graph.artefacts.length,
                functions: graph.functions,
                jumps: (r.counts && r.counts.jumps) || 0,
                trigger_points: (r.counts && r.counts.triggers) || 0,
                triggered_brs: (r.counts && r.counts.triggered_brs) || 0,
                findings_by_severity: r.findings_total_by_severity || {},
            },
            nodes: graph.snapshotNodes,
            edges: graph.edges,
            mermaid: graph.mermaid,
        };
        if (graph.nodesCapped) snapshot.nodes_capped = true;
        if (graph.edgesCapped) snapshot.edges_capped = true;

        return {
            meta: m,
            results: r,
            graph: graph,
            triggers: triggers,
            not_followed_total: notFollowedTotal,
            rule_names: this._ruleNames(),
            snapshot: snapshot,
        };
    },

    /** Next version for a run = max(version) + 1. */
    _nextVersion: function (runId) {
        var ga = new GlideAggregate(this.T.report);
        ga.addQuery('run', runId);
        ga.addAggregate('MAX', 'version');
        ga.query();
        if (ga.next()) {
            var max = parseInt(ga.getAggregate('MAX', 'version'), 10);
            if (!isNaN(max) && max > 0) return max + 1;
        }
        return 1;
    },

    _entryPoints: function (requestId) {
        var out = [];
        var ep = new GlideRecord(this.T.entry_point);
        ep.addQuery('request', requestId);
        ep.orderBy('ep_order');
        ep.setLimit(20);
        ep.query();
        while (ep.next()) {
            var fn = ep.getValue('function_name') || '';
            out.push((ep.getValue('field_name') || 'script') + (fn ? ' \u00b7 ' + (fn === '__body__' ? 'body' : fn + '()') : ''));
        }
        return out;
    },

    _ruleNames: function () {
        var map = {};
        var gr = new GlideRecord(this.T.rule);
        gr.setLimit(200);
        gr.query();
        while (gr.next()) map[gr.getValue('rule_id')] = gr.getValue('name') || '';
        return map;
    },

    /** Findings per node sys_id for a run. */
    _findingsByNode: function (runId) {
        var out = {};
        var ga = new GlideAggregate(this.T.finding);
        ga.addQuery('run', runId);
        ga.addAggregate('COUNT');
        ga.groupBy('node');
        ga.query();
        while (ga.next()) {
            var id = ga.getValue('node') || '';
            if (id) out[id] = parseInt(ga.getAggregate('COUNT'), 10) || 0;
        }
        return out;
    },

    /** artefact table -> artefact type (reverse of CGHPConstants.ARTEFACT_TABLES). */
    _artefactType: function (table, nodeType) {
        var map = CGHPConstants.ARTEFACT_TABLES;
        for (var k in map) {
            if (map.hasOwnProperty(k) && map[k] === table) return k;
        }
        return nodeType === 'external' ? 'external' : 'unknown';
    },

    /** Display name of a node's artefact; dynamic call expressions never become names (R10). */
    _safeName: function (nodeType, name) {
        var n = String(name || '');
        if (nodeType === 'unresolved' && n.indexOf('(missing)') !== 0 && !this.engine._isIdent(n)) return 'dynamic call';
        return n.substring(0, 200);
    },

    /**
     * Graph from node / jump records (plain GR, capped): artefact groups with their functions,
     * snapshot nodes / edges, jump in/out counts and the Mermaid source.
     */
    _graph: function (runId) {
        var findings = this._findingsByNode(runId);
        var nodes = [];
        var byId = {};
        var artefacts = [];
        var artIndex = {};
        var functions = 0;

        var nd = new GlideRecord(this.T.node);
        nd.addQuery('run', runId);
        nd.orderBy('depth');
        nd.orderBy('sys_created_on');
        nd.setLimit(this.NODE_CAP + 1);
        nd.query();
        var nodesCapped = false;
        while (nd.next()) {
            if (nodes.length >= this.NODE_CAP) {
                nodesCapped = true;
                break;
            }
            var sysId = nd.getUniqueValue();
            var type = nd.getValue('node_type') || '';
            var table = nd.getValue('artefact_table') || '';
            var artId = nd.getValue('artefact') || '';
            var name = this._safeName(type, nd.getValue('artefact_name'));
            var fn = nd.getValue('function_name') || '';
            var artKey = table + '|' + (artId || name);
            var art = artIndex[artKey];
            if (!art) {
                art = {
                    key: artKey,
                    name: name,
                    type: this._artefactType(table, type),
                    functions: [],
                    findings: 0,
                    jumps_in: 0,
                    jumps_out: 0,
                    internal: 0,
                };
                artIndex[artKey] = art;
                artefacts.push(art);
            }
            var fnLabel = !fn ? '' : fn === '__body__' ? 'body' : fn;
            var n = {
                id: 'n' + nodes.length,
                sys_id: sysId,
                kind: art.type,
                label: fnLabel && name.indexOf(fn) === -1 ? name + '.' + fnLabel : name,
                artefact: name,
                fn: fnLabel,
                severity: nd.getValue('worst_severity') || '',
                node_type: type,
                line_start: parseInt(nd.getValue('line_start'), 10) || 0,
                line_end: parseInt(nd.getValue('line_end'), 10) || 0,
                depth: parseInt(nd.getValue('depth'), 10) || 0,
                findings: findings[sysId] || 0,
                artKey: artKey,
            };
            if (type === 'analysed') functions++;
            art.functions.push(n);
            art.findings += n.findings;
            nodes.push(n);
            byId[sysId] = n;
        }

        var edges = [];
        var edgesCapped = false;
        var j = new GlideRecord(this.T.jump);
        j.addQuery('run', runId);
        j.orderBy('sequence');
        j.setLimit(this.EDGE_CAP + 1);
        j.query();
        while (j.next()) {
            if (edges.length >= this.EDGE_CAP) {
                edgesCapped = true;
                break;
            }
            var from = byId[j.getValue('from_node') || ''];
            var to = byId[j.getValue('to_node') || ''];
            var edge = {
                from: from ? from.id : '',
                to: to ? to.id : '',
                kind: j.getValue('kind') || '',
                seq: parseInt(j.getValue('sequence'), 10) || 0,
                line: parseInt(j.getValue('line'), 10) || 0,
                link_type: j.getValue('link_type') || '',
            };
            if (from && to) {
                if (from.artKey === to.artKey) {
                    artIndex[from.artKey].internal++;
                } else {
                    artIndex[from.artKey].jumps_out++;
                    artIndex[to.artKey].jumps_in++;
                }
            }
            edges.push(edge);
        }

        var snapshotNodes = [];
        for (var i = 0; i < nodes.length; i++) {
            snapshotNodes.push({
                id: nodes[i].id,
                kind: nodes[i].kind,
                label: nodes[i].label,
                artefact: nodes[i].artefact,
                'function': nodes[i].fn,
                severity: nodes[i].severity,
                node_type: nodes[i].node_type,
            });
        }
        return {
            nodes: nodes,
            snapshotNodes: snapshotNodes,
            edges: edges,
            artefacts: artefacts,
            functions: functions,
            nodesCapped: nodesCapped,
            edgesCapped: edgesCapped,
            mermaid: this._mermaid(nodes, edges),
        };
    },

    /** Mermaid flowchart TD: one declaration per node, one line per edge `n<i> -->|#seq kind| n<j>`. No code. */
    _mermaid: function (nodes, edges) {
        var lines = ['flowchart TD'];
        for (var i = 0; i < nodes.length; i++) {
            lines.push('    ' + nodes[i].id + '["' + this._mermaidLabel(nodes[i].label + ' (' + nodes[i].node_type + ')') + '"]');
        }
        for (var k = 0; k < edges.length; k++) {
            var e = edges[k];
            if (!e.from || !e.to) continue;
            lines.push('    ' + e.from + ' -->|#' + e.seq + ' ' + this._mermaidLabel(e.kind) + '| ' + e.to);
        }
        return lines.join('\n');
    },

    _mermaidLabel: function (text) {
        return String(text || '')
            .replace(/["'`\[\]{}()<>|#;&\\]/g, ' ')
            .replace(/\s+/g, ' ')
            .replace(/^\s+|\s+$/g, '')
            .substring(0, 120);
    },

    /** Adds sync / async BR counts and the total stored BR count to getResults trigger points. */
    _augmentTriggers: function (runId, list) {
        var extras = {};
        var t = new GlideRecord(this.T.trigger);
        t.addQuery('run', runId);
        t.orderBy('sys_created_on');
        t.setLimit(this.engine.RESULT_CAPS.triggers);
        t.query();
        while (t.next()) {
            var key = [
                t.node.nil() ? '' : String(t.node.artefact_name),
                t.node.nil() ? '' : String(t.node.function_name),
                parseInt(t.getValue('line'), 10) || 0,
                t.getValue('operation') || '',
                t.getValue('target_table') || '',
            ].join('|');
            if (!extras[key]) extras[key] = [];
            extras[key].push({
                sync: parseInt(t.getValue('sync_br_count'), 10) || 0,
                async_count: parseInt(t.getValue('async_br_count'), 10) || 0,
                br_total: this.engine._count(this.T.trig_br, 'trigger_point=' + t.getUniqueValue()),
            });
        }
        var out = [];
        for (var i = 0; i < list.length; i++) {
            var tp = list[i];
            var k2 = [tp.artefact_name || '', tp.function_name || '', tp.line || 0, tp.operation || '', tp.table || ''].join('|');
            var x = extras[k2] && extras[k2].length ? extras[k2].shift() : null;
            var copy = {};
            for (var f in tp) {
                if (tp.hasOwnProperty(f)) copy[f] = tp[f];
            }
            copy.sync = x ? x.sync : null;
            copy.async_count = x ? x.async_count : null;
            copy.br_total = x ? x.br_total : (tp.brs || []).length;
            out.push(copy);
        }
        return out;
    },

    /** Loads a frozen report with its run and request; checks visibility. */
    _reportContext: function (reportSysId) {
        var rp = new GlideRecord(this.T.report);
        if (!reportSysId || !rp.get(reportSysId)) return { ok: false, message: this.REPORT_NOT_FOUND };
        var run = new GlideRecord(this.T.run);
        if (!run.get(rp.getValue('run'))) return { ok: false, message: this.REPORT_NOT_FOUND };
        var req = new GlideRecord(this.T.request);
        if (!req.get(run.getValue('request'))) return { ok: false, message: this.REPORT_NOT_FOUND };
        if (!this.security.canSeeRequest(req)) return { ok: false, message: this.REPORT_NOT_FOUND };
        if (rp.getValue('status') !== 'frozen') return { ok: false, message: 'Only frozen reports can be exported.' };
        var snap = this._parseJson(rp.getValue('graph_snapshot')) || {};
        return {
            ok: true,
            report: rp,
            run: run,
            req: req,
            meta: {
                version: parseInt(rp.getValue('version'), 10) || 0,
                reason: this._clean(snap.reason, 200),
                generated_on: rp.getValue('generated_on') || '',
            },
        };
    },

    /**
     * Records why a PDF export failed as an 'export' interaction on the request (action pdf_failed), so the
     * reason is visible without system log access. Only the platform's error text is stored (no report content,
     * no code), trimmed to 300 characters. Never throws.
     */
    _tracePdfFailure: function (ctx, stage, err) {
        try {
            var detail = '';
            try {
                detail = String(err);
            } catch (ignoreText) {
                detail = 'unknown error';
            }
            detail = detail.replace(/\s+/g, ' ').substring(0, 300);
            this.rulebook.logInteraction(
                ctx.req.getUniqueValue(),
                'export',
                's6_results',
                '',
                { action: 'pdf_failed', stage: stage, report: ctx.report.getUniqueValue(), detail: detail },
                'PDF export of report v' + ctx.meta.version + ' failed (' + stage + ').'
            );
        } catch (ignoreTrace) {
            // tracing must not break the error path
        }
    },

    _fileBase: function (ctx) {
        var number = String(ctx.req.getValue('number') || '').replace(/[^A-Za-z0-9_-]/g, '');
        return 'CGHP-' + number + '-run' + (parseInt(ctx.run.getValue('run_number'), 10) || 0) + '-v' + ctx.meta.version;
    },

    /** Normalises convertToPDF results (object or string) to {ok, attachment, detail}. */
    _pdfResult: function (res) {
        var obj = res;
        if (res === null || res === undefined) return { ok: false, attachment: '', detail: 'empty result' };
        if (typeof res === 'string' || (typeof res === 'object' && typeof res.status === 'undefined' && typeof res.attachment_id === 'undefined')) {
            var s = String(res);
            obj = this._parseJson(s);
            if (!obj) {
                if (/^[0-9a-f]{32}$/.test(s)) return { ok: true, attachment: s, detail: '' };
                return { ok: false, attachment: '', detail: s.substring(0, 500) };
            }
        }
        var status = String(obj.status || '').toLowerCase();
        var att = obj.attachment_id ? String(obj.attachment_id) : '';
        var ok = status === 'success' || (!status && !!att);
        return { ok: ok, attachment: att, detail: 'status=' + status + ' message=' + String(obj.message || '').substring(0, 500) };
    },

    _findAttachment: function (reportId, fileName) {
        var at = new GlideRecord('sys_attachment');
        at.addQuery('table_name', this.T.report);
        at.addQuery('table_sys_id', reportId);
        at.addQuery('file_name', fileName);
        at.orderByDesc('sys_created_on');
        at.setLimit(1);
        at.query();
        return at.next() ? at.getUniqueValue() : '';
    },

    /* ================================================================ shared text helpers */

    _loc: function (f) {
        var label = f.artefact_name || '';
        var fn = f.function_name || '';
        if (fn) label += (label ? '.' : '') + (fn === '__body__' ? 'body' : fn);
        return label + (f.line ? ' line ' + f.line : '');
    },

    _ruleLabel: function (data, ruleId) {
        var name = data.rule_names[ruleId] || '';
        if (!ruleId) return name || 'Unknown rule';
        return name ? name + ' (' + ruleId + ')' : ruleId;
    },

    _statusText: function (m) {
        var s = m.status || '';
        if (s === 'truncated' && m.truncated_reason) s += ' (' + m.truncated_reason + ')';
        else if (s === 'partial' && m.truncated_reason === 'user_stop') s += ' (stopped by the user)';
        else if (s === 'partial') s += ' (some jumps skipped by the user)';
        return s;
    },

    /** R6: 'N of M' boundary / unresolved extensions used in this run. */
    _extensionsText: function (r) {
        var c = (r && r.counts) || {};
        var used = parseInt(c.extensions_used, 10) || 0;
        var cap = parseInt(c.extensions_cap, 10) || 0;
        return used + ' of ' + cap;
    },

    /** R6: marks jump log lines whose decision was user_add / user_asserted. */
    _jumpText: function (text) {
        var s = String(text || '');
        // engine line ends with '[status, decision]'
        if (/, user_asserted\]$/.test(s)) return s + ' (target provided by user)';
        if (/, user_add\]$/.test(s)) return s + ' (added by user)';
        return s;
    },

    /** R6: decision label for a not-followed entry. */
    _decisionText: function (d) {
        var v = String(d || '');
        if (v === 'user_skip') return 'skipped by you';
        if (v === 'user_add') return 'added by user';
        if (v === 'user_asserted') return 'target provided by user';
        return 'not followed';
    },

    /** Part D: baseline diff status label ('—' when not compared). */
    _diffText: function (status) {
        var s = String(status || '');
        return s ? this.DIFF_LABELS[s] || s.replace(/_/g, ' ') : '\u2014';
    },

    /** Part D: team decision of a finding as 'decision: reason' ('—' when none). */
    _teamDecisionText: function (f) {
        var d = f && f.decision ? f.decision : null;
        if (!d || !d.decision) return '\u2014';
        return d.decision + (d.reason ? ': ' + this._clean(d.reason, 300) : '') + (d.decided_by ? ' (' + d.decided_by + ')' : '');
    },

    /** Part D: comparison block of getResults ({compared:false} when none). */
    _comparisonData: function (r) {
        var c = (r && r.comparison) || {};
        return c.compared === true ? c : null;
    },

    /** Part D: baseline label 'CGHP0001154 run 1 (ended 2026-11-25 10:00:00 UTC)'. */
    _baselineText: function (b) {
        var x = b || {};
        return (x.request_number || '\u2014') + ' run ' + (x.run_number || 0) + (x.ended_at ? ' (ended ' + x.ended_at + ' UTC)' : '');
    },

    /** Part D: ordered [label, count] rows of the comparison counts. */
    _comparisonCounts: function (c) {
        var counts = c.counts || {};
        var order = ['new', 'resolved', 'changed', 'unchanged', 'not_compared'];
        var rows = [];
        for (var i = 0; i < order.length; i++) rows.push([this.DIFF_LABELS[order[i]], String(parseInt(counts[order[i]], 10) || 0)]);
        return rows;
    },

    _logWindow: function (m) {
        if (!m.log_window_start) return 'not correlated';
        return m.log_window_start + ' \u2013 ' + (m.log_window_end || 'now') + ' UTC';
    },

    _brLine: function (b) {
        var when = b.when || '';
        var lk = b.likelihood === 'may_run' ? 'may run' : 'will run';
        return when + (when === 'async' ? '' : ' ' + (b.order || 0)) + ' ' + (b.name || '(unnamed)') + ' (' + lk + ') \u2014 not analysed';
    },

    _metrics: function (item) {
        var parts = [];
        for (var k in this.METRIC_LABELS) {
            if (this.METRIC_LABELS.hasOwnProperty(k) && item.hasOwnProperty(k)) parts.push(this.METRIC_LABELS[k] + ' ' + item[k]);
        }
        return parts.join(', ');
    },

    _summarySentences: function (data) {
        var r = data.results;
        var bs = r.findings_total_by_severity || { high: 0, medium: 0, low: 0, info: 0 };
        var c = r.counts || {};
        var total = c.findings || 0;
        var out = [];
        var top = (r.top_findings || [])[0];
        if (top) {
            out.push('The main risk is a ' + top.severity + ' severity finding "' + this._ruleLabel(data, top.rule_id) + '" at ' + this._loc(top) + '.');
        } else {
            out.push('No performance findings were recorded for this run.');
        }
        out.push('The run recorded ' + total + ' finding(s): ' + (bs.high || 0) + ' high, ' + (bs.medium || 0) + ' medium, ' +
            (bs.low || 0) + ' low and ' + (bs.info || 0) + ' info.');
        if (r.runtime_evidence && r.runtime_evidence.correlated) {
            out.push((c.findings_confirmed || 0) + ' finding(s) are confirmed by runtime evidence.');
        } else {
            out.push('Runtime logs were not correlated, so no finding is runtime-confirmed yet.');
        }
        out.push('The analysis recorded ' + (c.triggers || 0) + ' trigger point(s) and ' + (data.not_followed_total || 0) +
            ' call target(s) that were not followed.');
        return out;
    },

    _methodItems: function (data) {
        var m = data.meta;
        var l = m.limits;
        var lim = function (v) {
            return v === null || v === undefined || v === '' ? 'not recorded' : String(v);
        };
        return [
            'Effective limits: max_depth ' + lim(l.max_depth) + ', max_nodes ' + lim(l.max_nodes) + ', max_run_seconds ' +
                lim(l.max_run_seconds) + ', stop profile ' + lim(l.profile) + '.',
            'Truncation: ' + (m.truncated_reason ? m.truncated_reason : 'none') + '.',
            'Reachability rule: every followed call is recorded with definite reachability (surrounding conditions are not evaluated); targets at or beyond max_depth are not followed and only analysed nodes count against max_nodes.',
            'Triggered Business Rules are listed from metadata only and never analysed.',
            'Transactions are read through the Global bridge global.CGHPTxnMetrics (installed separately by an admin); aggregates only.',
            'Boundary and unresolved references are followed only one at a time with user confirmation (R6).',
            'Baseline comparison matches findings by rule, artefact, function and normalised code line; code not reached in this run is reported as not compared, not as resolved.',
            'Code fragments are comment-stripped, redacted and capped at 200 characters.',
            'The code graph lists at most ' + this.NODE_CAP + ' nodes and ' + this.EDGE_CAP + ' jumps; result lists follow the engine caps.',
            'Report version ' + m.version + (m.reason ? ' \u2014 reason: ' + m.reason : '') + '. Frozen reports are never modified; a new version is a new record.',
        ];
    },

    /* ================================================================ HTML */

    S: {
        root: 'font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.45;color:#1d1d1d;background:#ffffff;max-width:1100px;',
        h1: 'font-size:24px;margin:0 0 4px 0;color:#1d1d1d;',
        h2: 'font-size:19px;margin:28px 0 8px 0;padding-bottom:4px;border-bottom:2px solid #2f6f8f;color:#1d1d1d;',
        h3: 'font-size:16px;margin:16px 0 6px 0;color:#1d1d1d;',
        table: 'border-collapse:collapse;width:100%;margin:6px 0 10px 0;',
        th: 'text-align:left;vertical-align:top;border:1px solid #c7c7c7;background:#eef3f6;padding:5px 7px;font-weight:bold;',
        td: 'text-align:left;vertical-align:top;border:1px solid #c7c7c7;padding:5px 7px;',
        code: 'font-family:Consolas,Menlo,monospace;font-size:12px;background:#f3f3f3;color:#1d1d1d;padding:1px 3px;word-break:break-all;',
        pre: 'font-family:Consolas,Menlo,monospace;font-size:12px;background:#f3f3f3;color:#1d1d1d;padding:8px;white-space:pre-wrap;word-break:break-all;',
        note: 'color:#4a4a4a;font-size:13px;',
        badge: 'display:inline-block;padding:0 6px;border-radius:8px;font-size:12px;border:1px solid #8a8a8a;background:#f5f5f5;color:#1d1d1d;',
    },

    SEV_STYLE: {
        high: 'background:#a4000f;color:#ffffff;border-color:#a4000f;',
        medium: 'background:#fff1d6;color:#6b3f00;border-color:#b26b00;',
        low: 'background:#e6f0fa;color:#0b3d6e;border-color:#0b5394;',
        info: 'background:#f0f0f0;color:#3a3a3a;border-color:#8a8a8a;',
    },

    /**
     * Report HTML (fragment for the HTML field): inline styles only, no scripts, no external resources,
     * every dynamic value escaped.
     * @param {Object} data from _collect
     * @returns {string}
     */
    buildHtml: function (data) {
        var m = data.meta;
        var r = data.results;
        var self = this;
        var S = this.S;
        var out = [];
        var i;
        var k;

        out.push('<div style="' + S.root + '">');
        out.push('<h1 style="' + S.h1 + '">' + this._h(m.app_name) + ' \u2014 Analysis report</h1>');
        out.push('<p style="' + S.note + '">' + this._h(m.request_number) + ' \u00b7 run ' + m.run_number + ' \u00b7 report v' + m.version + '</p>');

        // 1 cover
        var cover = [
            ['Application', m.app_name],
            ['Request', m.request_number],
            ['Run', String(m.run_number)],
            ['Analysed application', m.application || '\u2014'],
            ['Artefact', (m.artefact_type ? m.artefact_type + ': ' : '') + (m.artefact_name || '\u2014')],
            ['Entry points', m.entry_points.length ? m.entry_points.join('; ') : '\u2014'],
            ['Mode', m.mode || '\u2014'],
            ['Status', this._statusText(m)],
            ['Extensions used', this._extensionsText(r)],
            ['Generated on', m.generated_on ? m.generated_on + ' UTC' : '\u2014'],
            ['Rulebook version', m.rulebook_version || '\u2014'],
            ['Log window', this._logWindow(m)],
        ];
        var coverRows = [];
        for (i = 0; i < cover.length; i++) coverRows.push([cover[i][0], this._h(cover[i][1])]);
        if (m.diagram_url) coverRows.push(['Interactive diagram', '<a href="' + this._h(m.diagram_url) + '">' + this._h('Open interactive diagram') + '</a>']);
        out.push(this._hSection('cover', this._hTable(['Field', 'Value'], coverRows, true)));

        // 2 summary
        var sentences = this._summarySentences(data);
        out.push(this._hSection('summary', '<p>' + this._h(sentences.join(' ')) + '</p>'));

        // 3 improvements
        var tf = (r.top_findings || []).slice(0, this.IMPROVEMENTS_CAP);
        var impBody;
        if (!tf.length) {
            impBody = '<p style="' + S.note + '">No findings.</p>';
        } else {
            var impRows = [];
            for (i = 0; i < tf.length; i++) {
                var f = tf[i];
                impRows.push([
                    this._hSev(f.severity),
                    this._h(this._ruleLabel(data, f.rule_id)),
                    this._h(this._loc(f)),
                    this._h(f.problem),
                    this._h(f.improvement),
                    this._h(f.runtime_status ? f.runtime_status.replace(/_/g, ' ') : '\u2014'),
                    this._h(this._diffText(f.diff_status)),
                    this._h(this._teamDecisionText(f)),
                    this._hCode(f.code),
                ]);
            }
            impBody = this._hTable(['Severity', 'Rule', 'Location', 'Problem', 'Improvement', 'Runtime', 'Diff', 'Team decision', 'Code'], impRows);
        }
        out.push(this._hSection('improvements', impBody));

        // 4 graph
        var g = data.graph;
        var gb = [];
        gb.push('<p style="' + S.note + '">' + g.artefacts.length + ' artefact(s), ' + g.functions + ' analysed function(s), ' +
            ((r.counts && r.counts.jumps) || 0) + ' jump(s).' + (g.nodesCapped ? ' Node list capped at ' + this.NODE_CAP + '.' : '') + '</p>');
        if (g.artefacts.length) {
            gb.push('<ol>');
            for (i = 0; i < g.artefacts.length; i++) {
                var a = g.artefacts[i];
                gb.push('<li><strong>' + this._h(a.name) + '</strong> ' + this._hBadge(a.type.replace(/_/g, ' ')) + '<ul>');
                for (k = 0; k < a.functions.length; k++) {
                    var n = a.functions[k];
                    gb.push('<li>' + this._h(n.fn || n.label) + ' ' + this._hBadge(n.node_type.replace(/_/g, ' ')) +
                        (n.severity ? ' ' + this._hSev(n.severity) : '') + '</li>');
                }
                gb.push('</ul></li>');
            }
            gb.push('</ol>');
        }
        gb.push('<h3 style="' + S.h3 + '">Jump log</h3>');
        var jl = r.jump_log || [];
        if (!jl.length) {
            gb.push('<p style="' + S.note + '">No jumps.</p>');
        } else {
            gb.push('<ol>');
            for (i = 0; i < jl.length; i++) {
                gb.push('<li>' + this._h(this._jumpText(jl[i].text)) + (jl[i].code ? ' ' + this._hCode(jl[i].code) : '') + '</li>');
            }
            gb.push('</ol>');
            if (((r.counts && r.counts.jumps) || 0) > jl.length) {
                gb.push('<p style="' + S.note + '">First ' + jl.length + ' of ' + r.counts.jumps + ' jumps shown.</p>');
            }
        }
        gb.push('<details><summary>Mermaid flowchart source</summary><pre style="' + S.pre + '">' + this._h(g.mermaid) + '</pre></details>');
        out.push(this._hSection('graph', gb.join('')));

        // 5 artefacts
        var ab = [];
        if (!g.artefacts.length) ab.push('<p style="' + S.note + '">No artefacts recorded.</p>');
        for (i = 0; i < g.artefacts.length; i++) {
            var art = g.artefacts[i];
            ab.push('<h3 style="' + S.h3 + '">' + this._h(art.name) + ' <span style="' + S.note + '">(' + this._h(art.type.replace(/_/g, ' ')) + ')</span></h3>');
            ab.push('<p style="' + S.note + '">Jumps in: ' + art.jumps_in + ' \u00b7 jumps out: ' + art.jumps_out + ' \u00b7 internal: ' + art.internal +
                ' \u00b7 findings: ' + art.findings + '</p>');
            var fRows = [];
            for (k = 0; k < art.functions.length; k++) {
                var fnNode = art.functions[k];
                fRows.push([
                    this._h(fnNode.fn || '\u2014'),
                    this._h(fnNode.node_type.replace(/_/g, ' ')),
                    this._h(fnNode.line_start ? fnNode.line_start + '\u2013' + fnNode.line_end : '\u2014'),
                    String(fnNode.findings),
                ]);
            }
            ab.push(this._hTable(['Function', 'Node type', 'Lines', 'Findings'], fRows));
        }
        out.push(this._hSection('artefacts', ab.join('')));

        // 6 triggers
        var tb = [];
        var tps = data.triggers;
        if (!tps.length) {
            tb.push('<p style="' + S.note + '">No trigger points.</p>');
        } else {
            var tRows = [];
            for (i = 0; i < tps.length; i++) {
                var tp = tps[i];
                var brs = tp.brs || [];
                var brHtml = '';
                if (tp.suppressed) {
                    brHtml = 'setWorkflow(false): Business Rules suppressed';
                } else if (!brs.length) {
                    brHtml = tp.table ? 'No Business Rules' : 'Table unknown \u2014 Business Rules not listed';
                    brHtml = this._h(brHtml);
                } else {
                    var li = [];
                    for (k = 0; k < brs.length; k++) li.push('<li>' + this._h(this._brLine(brs[k])) + '</li>');
                    if (tp.br_total > brs.length) li.push('<li>' + this._h('+' + (tp.br_total - brs.length) + ' more') + '</li>');
                    brHtml = '<ul style="margin:0;padding-left:18px;">' + li.join('') + '</ul>';
                }
                if (tp.suppressed) brHtml = this._h(brHtml);
                tRows.push([
                    this._h(this._loc(tp)),
                    this._h(tp.operation),
                    this._h(tp.table || 'unknown'),
                    tp.in_loop ? 'yes' : 'no',
                    tp.suppressed ? 'yes' : 'no',
                    tp.sync === null ? '\u2014' : String(tp.sync),
                    tp.async_count === null ? '\u2014' : String(tp.async_count),
                    brHtml,
                ]);
            }
            tb.push(this._hTable(['Location', 'Operation', 'Table', 'In loop', 'Suppressed', 'Sync BRs', 'Async BRs', 'Business Rules'], tRows));
            if (((r.counts && r.counts.triggers) || 0) > tps.length) {
                tb.push('<p style="' + S.note + '">First ' + tps.length + ' of ' + r.counts.triggers + ' trigger points shown.</p>');
            }
        }
        tb.push('<p style="' + S.note + '">Business Rules the analysing user could not read are not stored and therefore not listed.</p>');
        out.push(this._hSection('triggers', tb.join('')));

        // 7 not followed
        var nf = r.not_followed || [];
        var nb;
        if (!nf.length) {
            nb = '<p style="' + S.note + '">Every call target was followed.</p>';
        } else {
            var nRows = [];
            for (i = 0; i < nf.length; i++) {
                nRows.push([
                    this._h(nf[i].name) + (nf[i].code ? ' ' + this._hCode(nf[i].code) : ''),
                    this._h(String(nf[i].type || '').replace(/_/g, ' ')),
                    this._h(nf[i].reason),
                    this._h(this._decisionText(nf[i].decision)),
                ]);
            }
            nb = this._hTable(['Name', 'Kind', 'Reason', 'Decision'], nRows);
            if (data.not_followed_total > nf.length) {
                nb += '<p style="' + S.note + '">First ' + nf.length + ' of ' + data.not_followed_total + ' shown.</p>';
            }
        }
        out.push(this._hSection('not_followed', nb));

        // 8 runtime
        var rt = r.runtime_evidence || {};
        var rb = [];
        if (!rt.correlated) {
            rb.push('<p>Not correlated' + (rt.skipped ? ' (log correlation was skipped).' : '.') + '</p>');
        } else {
            rb.push(this._hTable(['Field', 'Value'], [
                ['Correlated', 'yes'],
                ['Window', this._h(this._logWindow(m) + (rt.window_days ? ' (' + rt.window_days + ' days)' : ''))],
                ['Elevated read', rt.elevated ? 'yes' : 'no'],
                ['Findings confirmed / not observed / runtime only', this._h((rt.findings_confirmed || 0) + ' / ' +
                    (rt.findings_not_observed || 0) + ' / ' + (rt.findings_runtime_only || 0))],
            ], true));
            var src = rt.sources || [];
            if (src.length) {
                var sRows = [];
                for (i = 0; i < src.length; i++) {
                    sRows.push([this._h(src[i].label), this._h(src[i].status), String(src[i].matches || 0), this._h(src[i].reason || '')]);
                }
                rb.push('<h3 style="' + S.h3 + '">Sources</h3>' + this._hTable(['Source', 'Status', 'Matches', 'Reason'], sRows));
            }
            var items = (rt.items || []).slice(0, this.RUNTIME_CAP);
            if (items.length) {
                var eRows = [];
                for (i = 0; i < items.length; i++) {
                    eRows.push([this._h(items[i].target), this._h(items[i].source), this._h(items[i].confidence), this._h(this._metrics(items[i]))]);
                }
                rb.push('<h3 style="' + S.h3 + '">Evidence</h3>' + this._hTable(['Target', 'Source', 'Confidence', 'Metrics'], eRows));
            } else {
                rb.push('<p style="' + S.note + '">No evidence rows matched the analysed graph.</p>');
            }
        }
        out.push(this._hSection('runtime', rb.join('')));

        // 9 comparison with baseline (Part D)
        var cmp = this._comparisonData(r);
        var cb = [];
        if (!cmp) {
            cb.push('<p>No baseline</p>');
        } else {
            cb.push(this._hTable(['Field', 'Value'], [['Baseline', this._h(this._baselineText(cmp.baseline))]], true));
            var cRows = this._comparisonCounts(cmp);
            for (i = 0; i < cRows.length; i++) cRows[i] = [this._h(cRows[i][0]), this._h(cRows[i][1])];
            cb.push(this._hTable(['Status', 'Findings'], cRows));
            var removed = (cmp.removed || []).slice(0, this.REMOVED_CAP);
            if (removed.length) {
                var rmRows = [];
                for (i = 0; i < removed.length; i++) {
                    var rm = removed[i];
                    rmRows.push([
                        this._h(this._diffText(rm.status)),
                        this._h(this._ruleLabel(data, rm.rule_id)),
                        this._hSev(rm.severity),
                        this._h(rm.location || ''),
                    ]);
                }
                cb.push('<h3 style="' + S.h3 + '">Baseline findings no longer present</h3>' + this._hTable(['Status', 'Rule', 'Severity', 'Location'], rmRows));
            }
            var warns = cmp.warnings || [];
            if (warns.length) {
                var wl = [];
                for (i = 0; i < warns.length; i++) wl.push('<li>' + this._h(warns[i]) + '</li>');
                cb.push('<h3 style="' + S.h3 + '">Warnings</h3><ul>' + wl.join('') + '</ul>');
            }
        }
        out.push(this._hSection('comparison', cb.join('')));

        // 10 method
        var mi = this._methodItems(data);
        var ml = [];
        for (i = 0; i < mi.length; i++) ml.push('<li>' + self._h(mi[i]) + '</li>');
        out.push(this._hSection('method', '<ul>' + ml.join('') + '</ul>'));

        out.push('</div>');
        return out.join('\n');
    },

    _hSection: function (id, body) {
        var title = id;
        for (var i = 0; i < this.SECTIONS.length; i++) {
            if (this.SECTIONS[i].id === id) title = (i + 1) + '. ' + this.SECTIONS[i].title;
        }
        return '<section id="' + id + '"><h2 style="' + this.S.h2 + '">' + this._h(title) + '</h2>' + body + '</section>';
    },

    /** cells are already escaped HTML; headers are escaped here. */
    _hTable: function (headers, rows, firstColHeader) {
        var S = this.S;
        var h = ['<table style="' + S.table + '">'];
        h.push('<thead><tr>');
        for (var i = 0; i < headers.length; i++) h.push('<th style="' + S.th + '">' + this._h(headers[i]) + '</th>');
        h.push('</tr></thead><tbody>');
        for (var r = 0; r < rows.length; r++) {
            h.push('<tr>');
            for (var c = 0; c < rows[r].length; c++) {
                if (firstColHeader && c === 0) h.push('<th style="' + S.th + 'width:28%;">' + this._h(rows[r][c]) + '</th>');
                else h.push('<td style="' + S.td + '">' + rows[r][c] + '</td>');
            }
            h.push('</tr>');
        }
        h.push('</tbody></table>');
        return h.join('');
    },

    _hCode: function (code) {
        if (!code) return '';
        return '<code style="' + this.S.code + '">' + this._h(code) + '</code>';
    },

    _hBadge: function (text) {
        return '<span style="' + this.S.badge + '">' + this._h(text) + '</span>';
    },

    _hSev: function (sev) {
        var s = String(sev || 'info');
        return '<span style="' + this.S.badge + (this.SEV_STYLE[s] || '') + '">' + this._h(s) + '</span>';
    },

    /** HTML escape (& < > " '). */
    _h: function (v) {
        return String(v === null || v === undefined ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },

    /* ================================================================ Markdown */

    /**
     * Markdown export with the same 10 sections; Mermaid in a ```mermaid block, code only in backtick spans.
     * @param {Object} data from _collect
     * @returns {string}
     */
    buildMarkdown: function (data) {
        var m = data.meta;
        var r = data.results;
        var g = data.graph;
        var out = [];
        var i;
        var k;
        var self = this;
        var head = function (id) {
            for (var x = 0; x < self.SECTIONS.length; x++) {
                if (self.SECTIONS[x].id === id) return '## ' + (x + 1) + '. ' + self.SECTIONS[x].title;
            }
            return '## ' + id;
        };

        out.push('# ' + this._mdText(m.app_name) + ' \u2014 Analysis report');
        out.push('');
        out.push(this._mdText(m.request_number) + ' \u00b7 run ' + m.run_number + ' \u00b7 report v' + m.version);
        out.push('');

        // 1 cover
        out.push(head('cover'));
        out.push('');
        out.push('| Field | Value |');
        out.push('| --- | --- |');
        var cover = [
            ['Application', m.app_name],
            ['Request', m.request_number],
            ['Run', String(m.run_number)],
            ['Analysed application', m.application || '\u2014'],
            ['Artefact', (m.artefact_type ? m.artefact_type + ': ' : '') + (m.artefact_name || '\u2014')],
            ['Entry points', m.entry_points.length ? m.entry_points.join('; ') : '\u2014'],
            ['Mode', m.mode || '\u2014'],
            ['Status', this._statusText(m)],
            ['Extensions used', this._extensionsText(r)],
            ['Generated on', m.generated_on ? m.generated_on + ' UTC' : '\u2014'],
            ['Rulebook version', m.rulebook_version || '\u2014'],
            ['Log window', this._logWindow(m)],
        ];
        for (i = 0; i < cover.length; i++) out.push('| ' + this._mdText(cover[i][0]) + ' | ' + this._mdText(cover[i][1]) + ' |');
        out.push('');
        if (m.diagram_url) {
            // URL is a constant page plus URL-encoded sys_ids only: safe as plain text
            out.push('Interactive diagram: ' + m.diagram_url);
            out.push('');
        }

        // 2 summary
        out.push(head('summary'));
        out.push('');
        out.push(this._mdText(this._summarySentences(data).join(' ')));
        out.push('');

        // 3 improvements
        out.push(head('improvements'));
        out.push('');
        var tf = (r.top_findings || []).slice(0, this.IMPROVEMENTS_CAP);
        if (!tf.length) {
            out.push('No findings.');
        } else {
            out.push('| Severity | Rule | Location | Problem | Improvement | Runtime | Diff | Team decision | Code |');
            out.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
            for (i = 0; i < tf.length; i++) {
                var f = tf[i];
                out.push('| ' + [
                    this._mdText(f.severity),
                    this._mdText(this._ruleLabel(data, f.rule_id)),
                    this._mdText(this._loc(f)),
                    this._mdText(f.problem),
                    this._mdText(f.improvement),
                    this._mdText(f.runtime_status ? f.runtime_status.replace(/_/g, ' ') : '\u2014'),
                    this._mdText(this._diffText(f.diff_status)),
                    this._mdText(this._teamDecisionText(f)),
                    this._mdCode(f.code, true),
                ].join(' | ') + ' |');
            }
        }
        out.push('');

        // 4 graph
        out.push(head('graph'));
        out.push('');
        out.push(g.artefacts.length + ' artefact(s), ' + g.functions + ' analysed function(s), ' + ((r.counts && r.counts.jumps) || 0) + ' jump(s).' +
            (g.nodesCapped ? ' Node list capped at ' + this.NODE_CAP + '.' : ''));
        out.push('');
        for (i = 0; i < g.artefacts.length; i++) {
            var a = g.artefacts[i];
            out.push((i + 1) + '. **' + this._mdText(a.name) + '** (' + this._mdText(a.type.replace(/_/g, ' ')) + ')');
            for (k = 0; k < a.functions.length; k++) {
                var n = a.functions[k];
                out.push('    - ' + this._mdText(n.fn || n.label) + ' \u00b7 ' + this._mdText(n.node_type.replace(/_/g, ' ')) +
                    (n.severity ? ' \u00b7 ' + this._mdText(n.severity) : ''));
            }
        }
        out.push('');
        out.push('### Jump log');
        out.push('');
        var jl = r.jump_log || [];
        if (!jl.length) out.push('No jumps.');
        for (i = 0; i < jl.length; i++) {
            out.push((i + 1) + '. ' + this._mdText(this._jumpText(jl[i].text)) + (jl[i].code ? ' ' + this._mdCode(jl[i].code, false) : ''));
        }
        out.push('');
        out.push('```mermaid');
        out.push(g.mermaid);
        out.push('```');
        out.push('');

        // 5 artefacts
        out.push(head('artefacts'));
        out.push('');
        if (!g.artefacts.length) out.push('No artefacts recorded.');
        for (i = 0; i < g.artefacts.length; i++) {
            var art = g.artefacts[i];
            out.push('### ' + this._mdText(art.name) + ' (' + this._mdText(art.type.replace(/_/g, ' ')) + ')');
            out.push('');
            out.push('Jumps in: ' + art.jumps_in + ' \u00b7 jumps out: ' + art.jumps_out + ' \u00b7 internal: ' + art.internal + ' \u00b7 findings: ' + art.findings);
            out.push('');
            out.push('| Function | Node type | Lines | Findings |');
            out.push('| --- | --- | --- | --- |');
            for (k = 0; k < art.functions.length; k++) {
                var fn = art.functions[k];
                out.push('| ' + this._mdText(fn.fn || '\u2014') + ' | ' + this._mdText(fn.node_type.replace(/_/g, ' ')) + ' | ' +
                    (fn.line_start ? fn.line_start + '\u2013' + fn.line_end : '\u2014') + ' | ' + fn.findings + ' |');
            }
            out.push('');
        }

        // 6 triggers
        out.push(head('triggers'));
        out.push('');
        var tps = data.triggers;
        if (!tps.length) {
            out.push('No trigger points.');
        } else {
            out.push('| Location | Operation | Table | In loop | Suppressed | Sync BRs | Async BRs | Business Rules |');
            out.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
            for (i = 0; i < tps.length; i++) {
                var tp = tps[i];
                var brs = tp.brs || [];
                var brText;
                if (tp.suppressed) brText = 'setWorkflow(false): Business Rules suppressed';
                else if (!brs.length) brText = tp.table ? 'No Business Rules' : 'Table unknown \u2014 Business Rules not listed';
                else {
                    var parts = [];
                    for (k = 0; k < brs.length; k++) parts.push(this._brLine(brs[k]));
                    if (tp.br_total > brs.length) parts.push('+' + (tp.br_total - brs.length) + ' more');
                    brText = parts.join('; ');
                }
                out.push('| ' + [
                    this._mdText(this._loc(tp)),
                    this._mdText(tp.operation),
                    this._mdText(tp.table || 'unknown'),
                    tp.in_loop ? 'yes' : 'no',
                    tp.suppressed ? 'yes' : 'no',
                    tp.sync === null ? '\u2014' : String(tp.sync),
                    tp.async_count === null ? '\u2014' : String(tp.async_count),
                    this._mdText(brText),
                ].join(' | ') + ' |');
            }
        }
        out.push('');
        out.push('Business Rules the analysing user could not read are not stored and therefore not listed.');
        out.push('');

        // 7 not followed
        out.push(head('not_followed'));
        out.push('');
        var nf = r.not_followed || [];
        if (!nf.length) {
            out.push('Every call target was followed.');
        } else {
            out.push('| Name | Kind | Reason | Decision |');
            out.push('| --- | --- | --- | --- |');
            for (i = 0; i < nf.length; i++) {
                out.push('| ' + this._mdText(nf[i].name) + (nf[i].code ? ' ' + this._mdCode(nf[i].code, true) : '') + ' | ' +
                    this._mdText(String(nf[i].type || '').replace(/_/g, ' ')) + ' | ' + this._mdText(nf[i].reason) + ' | ' +
                    this._mdText(this._decisionText(nf[i].decision)) + ' |');
            }
            if (data.not_followed_total > nf.length) {
                out.push('');
                out.push('First ' + nf.length + ' of ' + data.not_followed_total + ' shown.');
            }
        }
        out.push('');

        // 8 runtime
        out.push(head('runtime'));
        out.push('');
        var rt = r.runtime_evidence || {};
        if (!rt.correlated) {
            out.push('Not correlated' + (rt.skipped ? ' (log correlation was skipped).' : '.'));
        } else {
            out.push('- Correlated: yes');
            out.push('- Window: ' + this._mdText(this._logWindow(m) + (rt.window_days ? ' (' + rt.window_days + ' days)' : '')));
            out.push('- Elevated read: ' + (rt.elevated ? 'yes' : 'no'));
            out.push('- Findings confirmed / not observed / runtime only: ' + (rt.findings_confirmed || 0) + ' / ' +
                (rt.findings_not_observed || 0) + ' / ' + (rt.findings_runtime_only || 0));
            var src = rt.sources || [];
            if (src.length) {
                out.push('');
                out.push('| Source | Status | Matches | Reason |');
                out.push('| --- | --- | --- | --- |');
                for (i = 0; i < src.length; i++) {
                    out.push('| ' + this._mdText(src[i].label) + ' | ' + this._mdText(src[i].status) + ' | ' + (src[i].matches || 0) + ' | ' +
                        this._mdText(src[i].reason || '') + ' |');
                }
            }
            var items = (rt.items || []).slice(0, this.RUNTIME_CAP);
            out.push('');
            if (items.length) {
                out.push('| Target | Source | Confidence | Metrics |');
                out.push('| --- | --- | --- | --- |');
                for (i = 0; i < items.length; i++) {
                    out.push('| ' + this._mdText(items[i].target) + ' | ' + this._mdText(items[i].source) + ' | ' +
                        this._mdText(items[i].confidence) + ' | ' + this._mdText(this._metrics(items[i])) + ' |');
                }
            } else {
                out.push('No evidence rows matched the analysed graph.');
            }
        }
        out.push('');

        // 9 comparison with baseline (Part D)
        out.push(head('comparison'));
        out.push('');
        var cmp = this._comparisonData(r);
        if (!cmp) {
            out.push('No baseline');
        } else {
            out.push('- Baseline: ' + this._mdText(this._baselineText(cmp.baseline)));
            out.push('');
            out.push('| Status | Findings |');
            out.push('| --- | --- |');
            var cRows = this._comparisonCounts(cmp);
            for (i = 0; i < cRows.length; i++) out.push('| ' + this._mdText(cRows[i][0]) + ' | ' + this._mdText(cRows[i][1]) + ' |');
            var removed = (cmp.removed || []).slice(0, this.REMOVED_CAP);
            if (removed.length) {
                out.push('');
                out.push('### Baseline findings no longer present');
                out.push('');
                out.push('| Status | Rule | Severity | Location |');
                out.push('| --- | --- | --- | --- |');
                for (i = 0; i < removed.length; i++) {
                    var rm = removed[i];
                    out.push('| ' + this._mdText(this._diffText(rm.status)) + ' | ' + this._mdText(this._ruleLabel(data, rm.rule_id)) + ' | ' +
                        this._mdText(rm.severity) + ' | ' + this._mdText(rm.location || '') + ' |');
                }
            }
            var warns = cmp.warnings || [];
            if (warns.length) {
                out.push('');
                out.push('### Warnings');
                out.push('');
                for (i = 0; i < warns.length; i++) out.push('- ' + this._mdText(warns[i]));
            }
        }
        out.push('');

        // 10 method
        out.push(head('method'));
        out.push('');
        var mi = this._methodItems(data);
        for (i = 0; i < mi.length; i++) out.push('- ' + this._mdText(mi[i]));
        out.push('');
        return out.join('\n');
    },

    /** Markdown prose: single line, Markdown / HTML special characters escaped. */
    _mdText: function (v) {
        return String(v === null || v === undefined ? '' : v)
            .replace(/\s+/g, ' ')
            .replace(/^\s+|\s+$/g, '')
            .replace(/([\\`*_\[\]<>|#])/g, '\\$1');
    },

    /** Inline code span; delimiter longer than any backtick run inside (backticks are escaped this way). */
    _mdCode: function (code, inTable) {
        var s = String(code || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
        if (!s) return '';
        if (inTable) s = s.replace(/\|/g, '\\|');
        var runs = s.match(/`+/g) || [];
        var longest = 0;
        for (var i = 0; i < runs.length; i++) if (runs[i].length > longest) longest = runs[i].length;
        var delim = new Array(longest + 2).join('`');
        return longest ? delim + ' ' + s + ' ' + delim : delim + s + delim;
    },

    /* ================================================================ helpers */

    DIAGRAM_PAGE: '/x_snc_code_graph_h_diagram.do',

    /** Relative URL of the interactive diagram viewer for a request / run (sys_ids URL-encoded). */
    _diagramUrl: function (requestId, runId) {
        var reqId = String(requestId || '');
        if (!reqId) return '';
        var url = this.DIAGRAM_PAGE + '?sysparm_request=' + encodeURIComponent(reqId);
        if (runId) url += '&sysparm_run=' + encodeURIComponent(String(runId));
        return url;
    },

    _clean: function (v, max) {
        if (v === null || v === undefined) return '';
        return String(v).replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '').substring(0, max || 200);
    },

    _parseJson: function (text) {
        if (!text) return null;
        try {
            return JSON.parse(String(text));
        } catch (e) {
            return null;
        }
    },

    _fail: function (method, e) {
        try {
            gs.error('Code Graph Health Scan report ' + method + ' error: ' + String(e));
        } catch (ignoreLog) {
            // logging must not break the error path
        }
        return this._env(false, this.GENERIC_ERROR, {});
    },

    _env: function (ok, message, data) {
        return { ok: !!ok, message: message || '', data: data || {} };
    },

    type: 'CGHPReportBuilder',
};
