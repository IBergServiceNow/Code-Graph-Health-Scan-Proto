var CGHPAgentTools = Class.create();
CGHPAgentTools.prototype = {
    initialize: function () {
        this.rulebook = new CGHPRulebook();
        this.settings = new CGHPSettings();
    },

    /** O18: table names and supported types come from CGHPConstants (single source). */
    REQUEST_TABLE: CGHPConstants.TABLES.request,
    ENTRY_POINT_TABLE: CGHPConstants.TABLES.entry_point,
    RUN_TABLE: CGHPConstants.TABLES.run,
    ARTEFACT_TABLES: CGHPConstants.ARTEFACT_TABLES,

    /** Artefact types supported by this shell (scheduled_job intentionally excluded). */
    SUPPORTED_TYPES: CGHPConstants.SUPPORTED_AGENT_TYPES,

    LIST_CAP: 20,
    FUNCTION_CAP: 30,
    MY_REQUESTS_CAP: 10,
    HISTORY_CAP: 3,

    BULK_FUNCTION_WORDS: ['all', '*', 'every', 'any'],
    EXCLUDED_FUNCTIONS: ['initialize', 'type'],

    /* ================================================================ 1. applications */

    /** Upper bound of candidate applications sorted in memory before paging. */
    APP_CANDIDATE_CAP: 500,
    /** How many of the user's latest requests are used to rank recently analysed applications. */
    RECENT_REQUEST_SCAN: 50,

    /**
     * Applications the user can analyse, 20 per page.
     * Only applications that contain at least one supported scripted artefact are listed; applications
     * the user analysed recently come first, the rest by name. Optional search on name or scope.
     * @param {string} search optional keyword(s)
     * @param {string} page page number starting at 1
     */
    listApplications: function (search, page) {
        try {
            if (!gs.hasRole('x_snc_code_graph_h.viewer')) {
                return this._fail('You need a Code Graph Health Scan role to use this agent.');
            }
            var s = this._str(search);
            var p = this._int(page);
            if (p === null || p < 1) p = 1;

            // Scopes that own at least one supported artefact (metadata totals, see _artefactCounts).
            var countsByScope = this._artefactCountsByScope();
            var scopeIds = [];
            for (var sc in countsByScope) {
                if (countsByScope.hasOwnProperty(sc)) scopeIds.push(sc);
            }
            if (!scopeIds.length) {
                return this._ok('No applications with analysable scripts found.', { apps: [], page: p, has_more: false, total: 0, capped: false }, [
                    { id: 'list_applications', label: 'Search with a different term' },
                ]);
            }

            // sys_app read ACLs only allow admins / scope admins, so analysts would see no applications.
            // Application name/scope is non-sensitive catalogue metadata: read it with a plain GlideRecord
            // (gated by the app role above, private apps excluded). Code stays protected: artefact
            // lists are read with GlideRecordSecure (S1).
            var candidates = [];
            var gr = new GlideRecord('sys_app');
            gr.addActiveQuery();
            gr.addQuery('private', '!=', true);
            gr.addQuery('sys_id', 'IN', scopeIds.join(','));
            if (s) {
                gr.addQuery('name', 'CONTAINS', s).addOrCondition('scope', 'CONTAINS', s);
            }
            gr.orderBy('name');
            gr.setLimit(this.APP_CANDIDATE_CAP);
            gr.query();
            while (gr.next()) {
                candidates.push({
                    sys_id: gr.getUniqueValue(),
                    name: gr.getValue('name'),
                    scope: gr.getValue('scope'),
                });
            }

            // Recently analysed applications first (by the user's latest requests), then by name.
            var recentRank = this._recentApplications();
            candidates.sort(function (a, b) {
                var ra = recentRank.hasOwnProperty(a.sys_id) ? recentRank[a.sys_id] : 99999;
                var rb = recentRank.hasOwnProperty(b.sys_id) ? recentRank[b.sys_id] : 99999;
                if (ra !== rb) return ra - rb;
                var na = String(a.name || '').toLowerCase();
                var nb = String(b.name || '').toLowerCase();
                return na < nb ? -1 : na > nb ? 1 : 0;
            });

            var total = candidates.length;
            var start = (p - 1) * this.LIST_CAP;
            var slice = candidates.slice(start, start + this.LIST_CAP);
            var hasMore = start + this.LIST_CAP < total;
            var apps = [];
            for (var i = 0; i < slice.length; i++) {
                apps.push({
                    sys_id: slice[i].sys_id,
                    name: slice[i].name,
                    scope: slice[i].scope,
                    recent: recentRank.hasOwnProperty(slice[i].sys_id),
                    counts: this._displayCounts(countsByScope[slice[i].sys_id]),
                });
            }

            var next = [];
            if (apps.length) next.push({ id: 'list_artefacts', label: 'Pick an application and an artefact type' });
            if (hasMore) next.push({ id: 'list_applications_next', label: 'Show page ' + (p + 1) });
            next.push({ id: 'list_applications', label: 'Search by application name' });

            var msg;
            if (!apps.length) {
                msg = s ? 'No application with analysable scripts matches "' + s + '".' : 'No applications on page ' + p + '.';
            } else {
                msg = 'Page ' + p + ': ' + apps.length + ' of ' + total + ' application(s) with analysable scripts.';
                if (hasMore) msg += ' More exist: show the next page or search by name.';
            }
            return this._ok(msg, { apps: apps, page: p, has_more: hasMore, total: total, capped: hasMore }, next);
        } catch (e) {
            return this._exception('listApplications', e);
        }
    },

    /**
     * Supported artefact counts grouped by scope, for every scope that owns at least one.
     * Metadata totals via GlideAggregate (no field values, not ACL-filtered); see _artefactCounts.
     * @returns {Object} scopeSysId -> { type: number }
     */
    _artefactCountsByScope: function () {
        var out = {};
        for (var i = 0; i < this.SUPPORTED_TYPES.length; i++) {
            var t = this.SUPPORTED_TYPES[i];
            var ga = new GlideAggregate(this.ARTEFACT_TABLES[t]);
            ga.addNotNullQuery('sys_scope');
            ga.addAggregate('COUNT');
            ga.groupBy('sys_scope');
            ga.query();
            while (ga.next()) {
                var scope = String(ga.getValue('sys_scope') || '');
                if (!scope || scope === 'global') continue;
                var n = parseInt(ga.getAggregate('COUNT'), 10) || 0;
                if (n <= 0) continue;
                if (!out.hasOwnProperty(scope)) {
                    out[scope] = {};
                    for (var z = 0; z < this.SUPPORTED_TYPES.length; z++) out[scope][this.SUPPORTED_TYPES[z]] = 0;
                }
                out[scope][t] = n;
            }
        }
        return out;
    },

    /** Counts for display: values above COUNT_CAP become "100+". */
    _displayCounts: function (counts) {
        var out = {};
        for (var z = 0; z < this.SUPPORTED_TYPES.length; z++) {
            var t = this.SUPPORTED_TYPES[z];
            var n = counts && counts[t] ? counts[t] : 0;
            out[t] = n > this.COUNT_CAP ? this.COUNT_CAP + '+' : n;
        }
        return out;
    },

    /**
     * Applications of the user's latest analysis requests, ranked by recency (0 = most recent).
     * Read with GlideRecordSecure: only requests the user can see.
     * @returns {Object} appSysId -> rank
     */
    _recentApplications: function () {
        var rank = {};
        var next = 0;
        var req = new GlideRecordSecure(this.REQUEST_TABLE);
        req.addQuery('opened_by', gs.getUserID());
        req.addNotNullQuery('application');
        req.orderByDesc('sys_created_on');
        req.setLimit(this.RECENT_REQUEST_SCAN);
        req.query();
        while (req.next()) {
            var app = String(req.getValue('application') || '');
            if (app && !rank.hasOwnProperty(app)) rank[app] = next++;
        }
        return rank;
    },

    /* ================================================================ 2. artefacts */

    listArtefacts: function (appSysId, type, search, page) {
        try {
            var appId = this._str(appSysId);
            var t = this._str(type);
            if (!appId) return this._fail('Select an application first.');
            if (!this._isSupported(t)) return this._unsupportedType(t);
            var table = this.ARTEFACT_TABLES[t];
            var s = this._str(search);
            var p = this._int(page);
            if (p === null || p < 1) p = 1;
            var start = (p - 1) * this.LIST_CAP;

            var gr = new GlideRecordSecure(table);
            gr.addQuery('sys_scope', appId);
            if (s) {
                if (t === 'script_include') {
                    gr.addQuery('name', 'CONTAINS', s).addOrCondition('api_name', 'CONTAINS', s);
                } else {
                    gr.addQuery('name', 'CONTAINS', s);
                }
            }
            gr.orderBy('name');
            // fetch one extra row to detect a next page
            gr.chooseWindow(start, start + this.LIST_CAP + 1);
            gr.query();
            var items = [];
            var hasMore = false;
            while (gr.next()) {
                if (items.length >= this.LIST_CAP) {
                    hasMore = true;
                    break;
                }
                items.push({
                    sys_id: gr.getUniqueValue(),
                    name: gr.getValue('name'),
                    active: gr.isValidField('active') ? gr.getValue('active') === '1' : true,
                    updated_on: gr.getValue('sys_updated_on'),
                    info: this._artefactInfo(t, gr),
                });
            }
            var next = [];
            if (items.length) next.push({ id: 'start_request', label: 'Start a request for one artefact' });
            if (hasMore) next.push({ id: 'list_artefacts_next', label: 'Show page ' + (p + 1) });
            if (!items.length) next.push({ id: 'list_artefacts', label: 'Try another type or search' });
            return this._ok(
                items.length ? 'Page ' + p + ': ' + items.length + ' ' + t + '(s).' : 'No ' + t + ' found.',
                { type: t, table: table, page: p, items: items, has_more: hasMore },
                next
            );
        } catch (e) {
            return this._exception('listArtefacts', e);
        }
    },

    /* ================================================================ 3. start request */

    startRequest: function (appSysId, type, artefactSysId, shortDescription) {
        try {
            // T8: only analysts (or higher) create requests
            if (!gs.hasRole('x_snc_code_graph_h.analyst')) return this._denyDrive('', 's1_app');
            var appId = this._str(appSysId);
            var t = this._str(type);
            var artefactId = this._str(artefactSysId);
            if (!appId) return this._fail('Select an application first.');
            if (!this._isSupported(t)) return this._unsupportedType(t);
            if (!artefactId) return this._fail(this.rulebook.format('MSG-R1'), 'MSG-R1');
            var table = this.ARTEFACT_TABLES[t];

            var secure = new GlideRecordSecure(table);
            if (!secure.get(artefactId)) {
                return this._fail('Artefact not found or no access.', 'MSG-R1');
            }
            var name = secure.getValue('name') || artefactId;

            // sys_scope can be hidden by field ACLs from non-admins: read it with a plain GlideRecord.
            var meta = new GlideRecord(table);
            var artefactScope = meta.get(artefactId) ? String(meta.getValue('sys_scope') || '') : '';
            if (artefactScope !== appId) {
                return this._fail(this.rulebook.format('MSG-SCOPE'), 'MSG-SCOPE');
            }

            var rate = this.rulebook.checkRateLimit(gs.getUserID(), appId);
            if (rate) return this._fail(rate.message, rate.message_id, { rule: rate.rule });

            var req = new GlideRecordSecure(this.REQUEST_TABLE);
            req.initialize();
            req.setValue('application', appId);
            req.setValue('artefact_table', table);
            req.setValue('artefact', artefactId);
            req.setValue('artefact_type', t);
            req.setValue('short_description', this._str(shortDescription) || 'Perf analysis: ' + t + ' ' + name);
            var reqId = req.insert();
            if (!reqId) {
                var reason = this._errorMessages();
                return this._fail('Request could not be created.' + (reason ? ' ' + reason : ''));
            }

            var created = new GlideRecordSecure(this.REQUEST_TABLE);
            var number = created.get(reqId) ? created.getValue('number') : '';

            this.rulebook.logInteraction(
                reqId,
                'select_app',
                's1_app',
                '',
                { application: appId, source: 'agent' },
                'Application selected.'
            );
            this.rulebook.logInteraction(
                reqId,
                'select_artefact',
                's2_artefact',
                'R1',
                { artefact_type: t, artefact_table: table, artefact: artefactId, name: name, source: 'agent' },
                'Artefact selected: ' + name
            );

            var history = [];
            var h = new GlideRecordSecure(this.REQUEST_TABLE);
            h.addQuery('artefact', artefactId);
            h.addQuery('sys_id', '!=', reqId);
            h.addQuery('analysis_status', 'IN', 'completed,partial,truncated');
            h.orderByDesc('sys_created_on');
            h.setLimit(this.HISTORY_CAP);
            h.query();
            while (h.next()) {
                history.push({
                    number: h.getValue('number'),
                    analysis_status: h.getValue('analysis_status'),
                    findings_high: this._int(h.getValue('findings_high')) || 0,
                    sys_created_on: h.getValue('sys_created_on'),
                });
            }

            return this._ok(
                'Request ' + number + ' created for ' + t + ' "' + name + '".',
                { request_sys_id: reqId, number: number, history: history },
                [{ id: 'list_entry_points', label: 'Choose entry points' }]
            );
        } catch (e) {
            return this._exception('startRequest', e);
        }
    },

    /* ================================================================ 4. entry point candidates */

    listEntryPoints: function (requestSysId) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var table = req.getValue('artefact_table');
            var artefactId = req.getValue('artefact');
            var type = req.getValue('artefact_type');
            if (!table || !artefactId) return this._fail(this.rulebook.format('MSG-R1'), 'MSG-R1');

            // T3 (S1): field contents come from the secure record only, unreadable fields are skipped
            var secure = new GlideRecordSecure(table);
            if (!secure.get(artefactId)) return this._fail('Artefact not found or no access.', 'MSG-R1');

            var fields = [];
            var hiddenFields = 0;
            var scripted = this.rulebook.getScriptFields(table);
            for (var f in scripted) {
                if (!scripted.hasOwnProperty(f)) continue;
                if (!secure.isValidField(f)) continue;
                if (!secure[f].canRead()) {
                    hiddenFields++;
                    continue;
                }
                var v = secure.getValue(f);
                if (!v || !String(v).trim()) continue;
                fields.push({ field_name: f, type: scripted[f], lines: String(v).split('\n').length });
            }

            var functions = [];
            var truncated = false;
            if (type === 'script_include' && secure.isValidField('script') && secure.script.canRead()) {
                var parsed = this._parseFunctions(secure.getValue('script'));
                truncated = parsed.length > this.FUNCTION_CAP;
                functions = parsed.slice(0, this.FUNCTION_CAP);
            }

            var selected = this._selectedEntryPoints(req.getUniqueValue());
            var selKeys = {};
            for (var i = 0; i < selected.length; i++) {
                selKeys[selected[i].field_name + '|' + (selected[i].function_name || '')] = true;
            }
            for (var j = 0; j < fields.length; j++) {
                fields[j].selected = !!selKeys[fields[j].field_name + '|'];
            }
            for (var k = 0; k < functions.length; k++) {
                functions[k].selected = !!selKeys['script|' + functions[k].name];
            }

            var eff = this.settings.getEffective(req).values;
            return this._ok(
                fields.length + ' scripted field(s)' + (type === 'script_include' ? ', ' + functions.length + ' function(s)' : '') + ' found.',
                {
                    artefact_type: type,
                    fields: fields,
                    functions: functions,
                    functions_truncated: truncated,
                    hidden_fields: hiddenFields,
                    selected: selected,
                    caps: { max_entry_points: eff.max_entry_points, max_functions_per_si: eff.max_functions_per_si },
                },
                [
                    { id: 'set_entry_point', label: 'Add one entry point' },
                    { id: 'review', label: 'Review the request' },
                ]
            );
        } catch (e) {
            return this._exception('listEntryPoints', e);
        }
    },

    /* ================================================================ 5. add entry point */

    setEntryPoint: function (requestSysId, fieldName, functionName) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var reqId = req.getUniqueValue();
            if (!this._canDrive(req)) return this._denyDrive(reqId, 's3_fields');
            var field = this._str(fieldName);
            var fn = this._str(functionName);
            var eff = this.settings.getEffective(req).values;

            if (fn && this.BULK_FUNCTION_WORDS.indexOf(fn.toLowerCase()) !== -1) {
                var bulk = this.rulebook.error('R2', 'MSG-R2', { cap: eff.max_functions_per_si }, 'Pick named functions one at a time.');
                this.rulebook.logBlocked(reqId, bulk, {
                    step: 's3_fields',
                    source: 'agent',
                    field_name: field,
                    function_name: fn,
                });
                return this._fail(bulk.message, bulk.message_id, { rule: bulk.rule });
            }

            var type = req.getValue('artefact_type');
            var ep = new GlideRecordSecure(this.ENTRY_POINT_TABLE);
            ep.initialize();
            ep.setValue('request', reqId);
            ep.setValue('field_name', field);
            if (fn) ep.setValue('function_name', fn);
            ep.setValue('language', type === 'client_script' ? 'client' : 'server');
            ep.setValue('role', field.toLowerCase().indexOf('condition') !== -1 ? 'condition' : 'body');
            ep.setValue('ep_order', this._countEntryPoints(reqId) + 1);

            // T3 (S1): validateEntryPoint reads the artefact with a plain GlideRecord (empty field /
            // function exists), so first make sure the user can read that field on the artefact.
            var artTable = req.getValue('artefact_table');
            var artId = req.getValue('artefact');
            if (field && artTable && artId) {
                var artSecure = new GlideRecordSecure(artTable);
                if (!artSecure.get(artId) || (artSecure.isValidField(field) && !artSecure[field].canRead())) {
                    var noRead = { rule: 'S1', message_id: 'MSG-S1', message: 'You cannot read this field.' };
                    this.rulebook.logBlocked(reqId, noRead, {
                        step: 's3_fields',
                        source: 'agent',
                        field_name: field,
                        function_name: fn,
                    });
                    return this._fail(noRead.message, noRead.message_id, { rule: 'S1' });
                }
            }

            var errors = this.rulebook.validateEntryPoint(ep, req, true);
            if (errors && errors.length) {
                this.rulebook.logBlocked(reqId, errors[0], {
                    step: 's3_fields',
                    source: 'agent',
                    field_name: field,
                    function_name: fn,
                });
                return this._fail(this._joinMessages(errors), errors[0].message_id, { rule: errors[0].rule, errors: errors });
            }

            var epId = ep.insert();
            if (!epId) {
                var reason = this._errorMessages();
                return this._fail(reason || 'The entry point could not be added (access denied or blocked by a rule).');
            }

            this.rulebook.logInteraction(
                reqId,
                'select_fields',
                's3_fields',
                fn ? 'R2' : 'R3',
                { field_name: field, function_name: fn, entry_point: epId, source: 'agent' },
                'Entry point added: ' + field + (fn ? '.' + fn : '')
            );

            return this._ok(
                'Entry point added: ' + field + (fn ? ' / ' + fn : '') + '.',
                { entry_point_sys_id: epId, selected: this._selectedEntryPoints(reqId) },
                [
                    { id: 'set_entry_point', label: 'Add another entry point' },
                    { id: 'review', label: 'Review the request' },
                ]
            );
        } catch (e) {
            return this._exception('setEntryPoint', e);
        }
    },

    /* ================================================================ 6. remove entry point */

    removeEntryPoint: function (requestSysId, entryPointSysId) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            if (!this._canDrive(req)) return this._denyDrive(req.getUniqueValue(), 's3_fields');
            if ((req.getValue('analysis_status') || 'draft') !== 'draft') {
                return this._fail(this.rulebook.format('MSG-LOCK'), 'MSG-LOCK');
            }
            var ep = new GlideRecordSecure(this.ENTRY_POINT_TABLE);
            var epId = this._str(entryPointSysId);
            if (!epId || !ep.get(epId) || ep.getValue('request') !== req.getUniqueValue()) {
                return this._fail('Entry point not found on this request or no access.');
            }
            var label = ep.getValue('field_name') + (ep.getValue('function_name') ? ' / ' + ep.getValue('function_name') : '');
            if (!ep.deleteRecord()) {
                var reason = this._errorMessages();
                return this._fail('The entry point could not be removed.' + (reason ? ' ' + reason : ''));
            }
            return this._ok(
                'Entry point removed: ' + label + '.',
                { selected: this._selectedEntryPoints(req.getUniqueValue()) },
                [
                    { id: 'set_entry_point', label: 'Add an entry point' },
                    { id: 'review', label: 'Review the request' },
                ]
            );
        } catch (e) {
            return this._exception('removeEntryPoint', e);
        }
    },

    /* ================================================================ 7. review */

    getReviewSummary: function (requestSysId) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var reqId = req.getUniqueValue();
            var effective = this.settings.getEffective(req);
            var start = this.rulebook.validateStart(req);

            var data = {
                request: {
                    sys_id: reqId,
                    number: req.getValue('number'),
                    application: req.getDisplayValue('application'),
                    artefact: req.getDisplayValue('artefact'),
                    artefact_type: req.getValue('artefact_type'),
                    analysis_status: req.getValue('analysis_status'),
                    max_depth: this._int(req.getValue('max_depth')),
                    max_nodes: this._int(req.getValue('max_nodes')),
                },
                entry_points: this._selectedEntryPoints(reqId),
                settings: {
                    values: effective.values,
                    allowed_modes: effective.values.allowed_modes,
                    profile: effective.values.profile,
                    warnings: effective.warnings,
                    refused: effective.refused,
                },
                readiness: { ok: start.ok, errors: start.errors },
            };

            this.rulebook.logInteraction(
                reqId,
                'confirm_scope',
                's4_review',
                '',
                { ready: start.ok, errors: start.errors.length, source: 'agent' },
                start.ok ? 'Review: ready to start.' : 'Review: ' + this._joinMessages(start.errors)
            );

            var next = start.ok
                ? [
                      { id: 'start_analysis', label: 'Start the analysis' },
                      { id: 'set_request_limits', label: 'Make limits stricter' },
                  ]
                : [{ id: 'set_entry_point', label: 'Fix entry points' }];
            next.push({ id: 'cancel_request', label: 'Cancel the request' });
            return this._ok(
                start.ok ? 'Request ' + data.request.number + ' is ready to start.' : 'Request is not ready: ' + this._joinMessages(start.errors),
                data,
                next
            );
        } catch (e) {
            return this._exception('getReviewSummary', e);
        }
    },

    /* ================================================================ 8. limits */

    setRequestLimits: function (requestSysId, maxDepth, maxNodes) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var reqId = req.getUniqueValue();
            if (!this._canDrive(req)) return this._denyDrive(reqId, 's4_review');
            if ((req.getValue('analysis_status') || 'draft') !== 'draft') {
                return this._fail(this.rulebook.format('MSG-LOCK'), 'MSG-LOCK');
            }
            var ceilings = this.settings.getEffective(null).values;
            var inputs = [
                { field: 'max_depth', raw: maxDepth },
                { field: 'max_nodes', raw: maxNodes },
            ];
            var changes = {};
            var any = false;
            for (var i = 0; i < inputs.length; i++) {
                var raw = this._str(inputs[i].raw);
                if (!raw) continue;
                var n = this._int(raw);
                if (n === null || n < 1) {
                    return this._fail(inputs[i].field + ' must be a positive whole number.');
                }
                var ceiling = ceilings[inputs[i].field];
                if (n > ceiling) {
                    var err = this.rulebook.error('R7', 'MSG-R7', {
                        value: ceiling,
                        property: 'x_snc_code_graph_h.limits.' + inputs[i].field,
                    });
                    this.rulebook.logBlocked(reqId, err, {
                        step: 's4_review',
                        source: 'agent',
                        field: inputs[i].field,
                        requested: n,
                    });
                    return this._fail(err.message, err.message_id, { rule: err.rule });
                }
                changes[inputs[i].field] = n;
                any = true;
            }
            if (!any) return this._fail('Provide max_depth and/or max_nodes.');

            for (var k in changes) {
                if (changes.hasOwnProperty(k)) req.setValue(k, changes[k]);
            }
            if (!req.update()) {
                var reason = this._errorMessages();
                return this._fail('Limits could not be updated.' + (reason ? ' ' + reason : ''));
            }
            return this._ok(
                'Limits updated.',
                { applied: changes, effective: { max_depth: this.settings.getEffective(req).values.max_depth, max_nodes: this.settings.getEffective(req).values.max_nodes } },
                [{ id: 'review', label: 'Review the request' }]
            );
        } catch (e) {
            return this._exception('setRequestLimits', e);
        }
    },

    /* ================================================================ 9. start */

    startAnalysis: function (requestSysId, mode) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var reqId = req.getUniqueValue();
            if (!this._canDrive(req)) return this._denyDrive(reqId, 's5_analysis');
            var m = this._str(mode).toLowerCase();
            var allowed = this._toList(this.settings.getEffective(req).values.allowed_modes);
            if (!m || allowed.indexOf(m) === -1) {
                return this._fail('Mode "' + m + '" is not allowed. Allowed modes: ' + allowed.join(', ') + '.', '', {
                    allowed_modes: allowed,
                });
            }
            if ((req.getValue('analysis_status') || 'draft') !== 'draft') {
                return this._fail('Only Draft requests can be started (current status: ' + req.getValue('analysis_status') + ').');
            }

            req.setValue('mode', m);
            req.setValue('analysis_status', 'running');
            var updated = req.update();

            var check = this._getRequest(reqId);
            var status = check ? check.getValue('analysis_status') : '';
            if (!updated || !check || status === 'draft') {
                var reasons = check ? this.rulebook.validateStart(check).errors : [];
                var msg = reasons.length ? this._joinMessages(reasons) : this._errorMessages() || 'The request could not be started.';
                return this._fail(msg, reasons.length ? reasons[0].message_id : '', { errors: reasons });
            }

            this.rulebook.logInteraction(
                reqId,
                'choose_mode',
                's5_analysis',
                '',
                { mode: m, source: 'agent' },
                'Analysis started in mode ' + m + '.'
            );
            var number = check.getValue('number');

            // Option A: the engine runs inline; step_through pauses before the first cross-artefact jump
            var res = new CGHPEngine().start(reqId);
            return this._engineEnvelope(reqId, number, m, res, 'Request ' + number + ' was started but the analysis failed: ');
        } catch (e) {
            return this._exception('startAnalysis', e);
        }
    },

    /* ================================================================ 9b. step-through decision */

    DECISIONS: ['continue', 'skip', 'stop'],

    decideJump: function (requestSysId, decision) {
        try {
            var d = this._str(decision).toLowerCase();
            if (this.DECISIONS.indexOf(d) === -1) {
                return this._fail('Decision must be continue, skip or stop.', '', { options: this.DECISIONS.slice() });
            }
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            if (!this._canDrive(req)) return this._denyDrive(req.getUniqueValue(), 's5_analysis');
            if (req.getValue('analysis_status') !== 'awaiting_user') {
                return this._fail('No pending decision', '', { analysis_status: req.getValue('analysis_status') }, [
                    { id: 'get_results', label: 'Show the results' },
                ]);
            }
            var runId = req.getValue('latest_run');
            if (!runId) return this._fail('No pending decision');
            if (!this._runBelongs(runId, req.getUniqueValue())) return this._denyRun(req.getUniqueValue(), runId);
            // R6: an extension pause (boundary / dynamic call) is answered with Decide Extension only
            var pending = this._pendingDecision(runId);
            if (pending && pending.type === 'extension') {
                return this._fail(
                    'The analysis is waiting for an extension decision: use Decide Extension (add, skip or provide a target).',
                    '',
                    { pending_decision: pending, analysis_status: req.getValue('analysis_status') },
                    this._extensionNext(pending)
                );
            }
            var res = new CGHPEngine().resume(runId, d, req.getUniqueValue());
            return this._engineEnvelope(req.getUniqueValue(), req.getValue('number'), req.getValue('mode'), res, '');
        } catch (e) {
            return this._exception('decideJump', e);
        }
    },

    /* ================================================================ 9b2. extension decision (R6) */

    EXT_DECISIONS: ['add', 'skip', 'assert'],
    EXT_BULK_WORDS: ['all', '*', 'every', 'any'],
    EXT_BULK_MESSAGE: 'Extensions are added one at a time.',

    /**
     * R6: answer a paused analysis that reached code outside the application (add / skip) or a
     * dynamic call (assert with one Script Include name or Name.method / skip). One reference at a time.
     * @param {string} requestSysId
     * @param {string} decision add | skip | assert (case-insensitive)
     * @param {string} target Script Include name, optionally Name.method (assert only)
     */
    decideExtension: function (requestSysId, decision, target) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var reqId = req.getUniqueValue();
            if (!this._canDrive(req)) return this._denyDrive(reqId, 's5_analysis');
            var runId = req.getValue('latest_run');
            if (!runId) {
                return this._fail('No pending decision', '', { analysis_status: req.getValue('analysis_status') }, [
                    { id: 'get_results', label: 'Show the results' },
                ]);
            }
            if (!this._runBelongs(runId, reqId)) return this._denyRun(reqId, runId);

            var d = this._str(decision).toLowerCase();
            var t = this._str(target);
            if (this._isBulkExtension(d) || this._isBulkExtension(t)) {
                var bulk = { rule: 'R6', message_id: 'MSG-R6', message: this.EXT_BULK_MESSAGE };
                this.rulebook.logBlocked(reqId, bulk, {
                    step: 's5_analysis',
                    source: 'agent',
                    decision: d.substring(0, 100),
                    target: t.substring(0, 200),
                });
                return this._fail(bulk.message, bulk.message_id, { rule: 'R6', pending_decision: this._pendingDecision(runId) });
            }
            if (this.EXT_DECISIONS.indexOf(d) === -1) {
                return this._fail('Decision must be add, skip or assert.', '', { options: this.EXT_DECISIONS.slice() });
            }
            var res = new CGHPEngine().decideExtension(runId, d, t, reqId);
            return this._engineEnvelope(reqId, req.getValue('number'), req.getValue('mode'), res, '');
        } catch (e) {
            return this._exception('decideExtension', e);
        }
    },

    /** True when the text asks for several references at once ('add all', 'all', '*', 'every', 'any'). */
    _isBulkExtension: function (text) {
        var s = this._str(text).toLowerCase();
        if (!s) return false;
        if (s.indexOf('*') !== -1) return true;
        var tokens = s.split(/[\s.,;]+/);
        for (var i = 0; i < tokens.length; i++) {
            if (tokens[i] && this.EXT_BULK_WORDS.indexOf(tokens[i]) !== -1) return true;
        }
        return false;
    },

    /** Parsed pending_decision of a run (plain read: the run was proven to belong to a secure-readable request). */
    _pendingDecision: function (runId) {
        if (!runId) return null;
        var run = new GlideRecord(this.RUN_TABLE);
        if (!run.get(runId)) return null;
        var raw = run.getValue('pending_decision');
        if (!raw) return null;
        try {
            return JSON.parse(String(raw));
        } catch (e) {
            return null;
        }
    },

    _fnText: function (fn) {
        if (!fn) return '';
        return fn === '__body__' ? 'body' : String(fn);
    },

    /** R6 pause text: boundary -> add or skip, unresolved (dynamic call) -> provide a target or skip. */
    _extensionText: function (p) {
        var from = (p && p.from) || {};
        var fromFn = this._fnText(from['function']);
        var fromText = (from.artefact ? from.artefact + (fromFn ? '.' : '') : '') + fromFn;
        if (p && p.kind === 'unresolved') {
            return 'Dynamic call at ' + (fromText || 'the current function') + ' line ' + (from.line || 0) +
                ': provide the target Script Include (Name or Name.method) or skip.';
        }
        var tg = (p && p.target) || {};
        var to = (p && p.to) || {};
        var art = tg.artefact_name || tg.artefact || to.artefact_name || '';
        var fn = this._fnText(tg['function'] || to['function']);
        return 'Outside the application: ' + art + (fn ? '.' + fn : '') + ' (from ' + (fromText || 'the current function') +
            (from.line ? ' line ' + from.line : '') + '). Add it (' + (p && p.used !== undefined ? p.used : 0) + ' of ' +
            (p && p.cap !== undefined ? p.cap : 0) + ' used) or skip?';
    },

    _extensionNext: function (p) {
        if (p && p.kind === 'unresolved') {
            return [
                { id: 'assert', label: 'Provide target (one Script Include name or Name.method)' },
                { id: 'skip', label: 'Skip this dynamic call' },
            ];
        }
        return [
            { id: 'add', label: 'Add it (' + (p && p.used !== undefined ? p.used : 0) + ' of ' + (p && p.cap !== undefined ? p.cap : 0) + ' used)' },
            { id: 'skip', label: 'Skip it' },
        ];
    },

    /* ================================================================ 9c. results */

    getResults: function (requestSysId) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var runId = req.getValue('latest_run');
            if (!runId) return this._fail('This request has no analysis run yet.', '', { analysis_status: req.getValue('analysis_status') });
            if (!this._runBelongs(runId, req.getUniqueValue())) return this._denyRun(req.getUniqueValue(), runId);
            var res = new CGHPEngine().getResults(runId, req.getUniqueValue());
            if (!res.ok) return this._fail(res.message, '', res.data);
            if (!res.data) res.data = {};
            res.data.diagram_link = this._diagramLink(req.getUniqueValue(), runId);
            var next = [
                { id: 'show_jump_log', label: 'Show the jump log' },
                { id: 'more_findings', label: 'Show more findings' },
                { id: 'done', label: 'Done' },
            ];
            if (req.getValue('analysis_status') === 'awaiting_user') {
                var pend = this._pendingDecision(runId);
                if (pend && pend.type === 'extension') {
                    next.unshift({ id: 'decide_extension', label: 'Add, skip or provide a target for the pending extension' });
                } else {
                    next.unshift({ id: 'decide_jump', label: 'Continue, skip or stop the pending jump' });
                }
            }
            return this._ok('Request ' + req.getValue('number') + ': ' + res.message, res.data, next);
        } catch (e) {
            return this._exception('getResults', e);
        }
    },

    /* ================================================================ 9d. log correlation (R9) */

    /**
     * R9 step 2: correlate the finished analysis with this instance's logs (metrics only) through
     * CGHPLogCorrelator, or record that the user skipped it. Only drivers of the request may run it.
     * @param {string} requestSysId
     * @param {string} windowDays number of days (1..logs.max_window_days) or 'skip'
     */
    correlateLogs: function (requestSysId, windowDays) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var reqId = req.getUniqueValue();
            if (!this._canDrive(req)) return this._denyDrive(reqId, 's6_results');
            var maxDays = this._maxLogWindowDays();
            var w = this._str(windowDays);
            if (w.toLowerCase() === 'skip') {
                this.rulebook.logInteraction(reqId, 'log_window', 's6_results', 'R9', { skipped: true }, 'Log correlation skipped.');
                return this._ok(
                    'Log correlation skipped.',
                    { request_sys_id: reqId, number: req.getValue('number'), skipped: true, max_window_days: maxDays },
                    [{ id: 'show_results', label: 'Show results with runtime evidence' }]
                );
            }
            var res = new CGHPLogCorrelator().correlate(reqId, w);
            var d = (res && res.data) || {};
            var data = {
                request_sys_id: reqId,
                number: req.getValue('number'),
                skipped: false,
                max_window_days: d.max_window_days || maxDays,
                run_sys_id: d.run_sys_id || '',
                window_days: d.window_days !== undefined ? d.window_days : null,
                window_start: d.window_start || '',
                window_end: d.window_end || '',
                elevated: d.elevated === true,
                sources: d.sources || [],
                evidence_count: d.evidence_count || 0,
                findings_confirmed: d.findings_confirmed || 0,
                findings_not_observed: d.findings_not_observed || 0,
                runtime_only_added: d.runtime_only_added || 0,
            };
            if (d.report) {
                data.report = d.report;
                data.diagram_link = this._diagramLink(reqId, d.run_sys_id || req.getValue('latest_run'));
            }
            if (!res || !res.ok) {
                return this._fail(
                    res ? res.message : 'Log correlation failed.',
                    d.max_window_days ? 'MSG-R9' : '',
                    data,
                    [{ id: 'get_results', label: 'Show the results' }]
                );
            }
            return this._ok(res.message, data, [{ id: 'show_results', label: 'Show results with runtime evidence' }]);
        } catch (e) {
            return this._exception('correlateLogs', e);
        }
    },

    /* ================================================================ 9e. report */

    REPORT_FORMATS: ['markdown', 'pdf'],
    REPORT_TABLE: 'x_snc_code_graph_h_report',

    /**
     * Latest frozen report of the request's latest run: metadata, attachments and link only.
     * Never returns the report body (keeps the LLM context small, no HTML injection surface).
     * Read-only: every user who can read the request (viewer included) may call it.
     */
    getReport: function (requestSysId) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var reqId = req.getUniqueValue();
            var number = req.getValue('number');
            var runId = req.getValue('latest_run');
            if (!runId) return this._fail('This request has no analysis run yet.', '', { number: number });
            if (!this._runBelongs(runId, reqId)) return this._denyRun(reqId, runId);
            var latest = new CGHPReportBuilder().getLatest(reqId);
            if (!latest || !latest.ok) {
                return this._fail(latest ? latest.message : 'No report exists for the latest run yet.', '', { number: number }, [
                    { id: 'get_results', label: 'Show the results' },
                ]);
            }
            var d = latest.data || {};
            var atts = [];
            var src = d.attachments || [];
            for (var i = 0; i < src.length; i++) {
                atts.push({ file_name: src[i].file_name || '', content_type: src[i].content_type || '' });
            }
            return this._ok(
                'Request ' + number + ': report v' + d.version + ' (' + atts.length + ' attachment(s)).',
                {
                    number: number,
                    report_sys_id: d.report_sys_id,
                    version: d.version,
                    generated_on: d.generated_on || '',
                    attachments: atts,
                    report_link: this._url('/' + this.REPORT_TABLE + '.do?sys_id=' + d.report_sys_id),
                    request_link: this._url('/' + this.REQUEST_TABLE + '.do?sys_id=' + reqId),
                    diagram_link: this._diagramLink(reqId, runId),
                },
                [
                    { id: 'export_markdown', label: 'Export Markdown' },
                    { id: 'export_pdf', label: 'Export PDF' },
                ]
            );
        } catch (e) {
            return this._exception('getReport', e);
        }
    },

    /**
     * Attach the latest frozen report as Markdown or PDF. Read-only action: viewers may export too;
     * every export is traced (the report builder logs successful exports, a skipped PDF is logged here).
     * @param {string} requestSysId
     * @param {string} format markdown | pdf (case-insensitive)
     */
    exportReport: function (requestSysId, format) {
        try {
            var f = this._str(format).toLowerCase();
            if (this.REPORT_FORMATS.indexOf(f) === -1) {
                return this._fail('Format must be markdown or pdf.', '', { formats: this.REPORT_FORMATS.slice() });
            }
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var reqId = req.getUniqueValue();
            var runId = req.getValue('latest_run');
            if (!runId) return this._fail('This request has no analysis run yet.', '', { number: req.getValue('number') });
            if (!this._runBelongs(runId, reqId)) return this._denyRun(reqId, runId);
            var builder = new CGHPReportBuilder();
            var latest = builder.getLatest(reqId);
            if (!latest || !latest.ok) {
                return this._fail(latest ? latest.message : 'No report exists for the latest run yet.', '', { format: f }, [
                    { id: 'get_results', label: 'Show the results' },
                ]);
            }
            var reportId = latest.data.report_sys_id;
            var res = f === 'pdf' ? builder.exportPdf(reportId) : builder.exportMarkdown(reportId);
            var d = (res && res.data) || {};
            var data = {
                format: f,
                file_name: d.file_name || '',
                skipped: d.skipped === true,
            };
            if (d.attachment_sys_id) data.attachment_link = this._url('/sys_attachment.do?sys_id=' + d.attachment_sys_id);
            if (!res || !res.ok) {
                if (data.skipped) {
                    try {
                        this.rulebook.logInteraction(
                            reqId,
                            'export',
                            's6_results',
                            '',
                            { action: f, report: reportId, skipped: true, source: 'agent' },
                            'PDF export skipped: not available on this instance.'
                        );
                    } catch (logErr) {
                        gs.error(String(logErr));
                    }
                    return this._fail(res.message, '', data, [
                        { id: 'export_markdown', label: 'Export Markdown' },
                        { id: 'done', label: 'Done' },
                    ]);
                }
                return this._fail(res ? res.message : 'The export failed.', '', data, [{ id: 'get_report', label: 'Show the report' }]);
            }
            return this._ok(res.message, data, [
                { id: 'get_report', label: 'Show the report' },
                { id: 'done', label: 'Done' },
            ]);
        } catch (e) {
            return this._exception('exportReport', e);
        }
    },

    /* ================================================================ 9f. baseline + team decisions (Part D) */

    DECISION_TABLE: CGHPConstants.TABLES.decision,
    FINDING_TABLE: CGHPConstants.TABLES.finding,
    FINDING_DECISIONS: ['accepted', 'ignored', 'fixed'],
    DECISION_REASON_MESSAGE: 'A reason is required to ignore a finding.',
    DECISION_LEAD_MESSAGE: 'Only a lead of the owning team can decide on findings.',
    DECISION_ONE_MESSAGE: 'Findings are decided one at a time: give exactly one finding.',
    MONTHS: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],

    /**
     * Part D: earlier finished analysis of the same team, artefact and entry points that can be used
     * as baseline (CGHPBaseline.findCandidate). Read-only.
     * @param {string} requestSysId
     */
    getPriorAnalyses: function (requestSysId) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var res = new CGHPBaseline().findCandidate(req.getUniqueValue());
            if (!res || !res.ok) return this._fail(res ? res.message : 'Earlier analyses could not be checked.');
            var d = res.data || {};
            if (!d.run_sys_id) {
                return this._ok(res.message || 'No earlier comparable analysis.', { found: false }, [
                    { id: 'review', label: 'Review the request' },
                ]);
            }
            var f = d.findings || {};
            var age = d.age_days === null || d.age_days === undefined ? '' : ', ' + d.age_days + ' days old';
            var msg = 'An earlier comparable analysis exists: ' + (d.request_number || '') + ' run ' + (d.run_number || 0) + ' (' +
                this._shortDate(d.ended_at) + ', ' + (f.high || 0) + ' high, ' + (f.medium || 0) + ' medium, ' + (f.low || 0) + ' low' +
                age + '). Compare with it?';
            var data = {
                found: true,
                run_sys_id: d.run_sys_id,
                request_number: d.request_number || '',
                run_number: d.run_number || 0,
                ended_at: d.ended_at || '',
                age_days: d.age_days === undefined ? null : d.age_days,
                findings: { high: f.high || 0, medium: f.medium || 0, low: f.low || 0 },
            };
            // the candidate was proven visible by findCandidate: its request id is read with a plain GlideRecord
            var otherReq = this._runRequestId(d.run_sys_id);
            if (otherReq) data.request_link = this._url('/' + this.REQUEST_TABLE + '.do?sys_id=' + otherReq);
            return this._ok(msg, data, [
                { id: 'compare', label: 'Compare with it' },
                { id: 'fresh', label: 'Start fresh' },
            ]);
        } catch (e) {
            return this._exception('getPriorAnalyses', e);
        }
    },

    /**
     * Part D: use an earlier run as baseline (or clear it with an empty runSysId = start fresh).
     * Only while the request is Draft; only drivers of the request.
     * @param {string} requestSysId
     * @param {string} runSysId run from Get Prior Analyses, '' to start fresh
     */
    setBaseline: function (requestSysId, runSysId) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var reqId = req.getUniqueValue();
            if (!this._canDrive(req)) return this._denyDrive(reqId, 's2_artefact');
            if ((req.getValue('analysis_status') || 'draft') !== 'draft') {
                return this._fail('Choose the baseline before starting the analysis.', '', { analysis_status: req.getValue('analysis_status') }, [
                    { id: 'get_results', label: 'Show the results' },
                ]);
            }
            var runId = this._str(runSysId);
            var res = new CGHPBaseline().setBaseline(reqId, runId);
            if (!res || !res.ok) {
                return this._fail(res ? res.message : 'The baseline could not be set.', '', {}, [
                    { id: 'fresh', label: 'Start fresh' },
                    { id: 'review', label: 'Review the request' },
                ]);
            }
            var d = res.data || {};
            var number = req.getValue('number') || '';
            if (!runId) {
                return this._ok('Request ' + number + ' starts fresh: no baseline comparison.', { request_sys_id: reqId, number: number, baseline: null }, [
                    { id: 'review', label: 'Review the request' },
                ]);
            }
            return this._ok(
                'Request ' + number + ' will be compared with ' + (d.request_number || '') + ' run ' + (d.run_number || 0) + '.',
                {
                    request_sys_id: reqId,
                    number: number,
                    baseline: {
                        run_sys_id: d.run_sys_id || runId,
                        request_number: d.request_number || '',
                        run_number: d.run_number || 0,
                        ended_at: d.ended_at || '',
                    },
                },
                [{ id: 'review', label: 'Review the request' }]
            );
        } catch (e) {
            return this._exception('setBaseline', e);
        }
    },

    /**
     * Part D: record a team decision on ONE finding of the request's latest run.
     * Leads (or admins) of the request's assignment group only; a reason is mandatory for ignored.
     * @param {string} requestSysId
     * @param {string} findingSysId exactly one finding sys_id (from Get Results top_findings)
     * @param {string} decision accepted | ignored | fixed (case-insensitive)
     * @param {string} reason mandatory for ignored
     */
    decideFinding: function (requestSysId, findingSysId, decision, reason) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            var reqId = req.getUniqueValue();
            var fid = this._str(findingSysId);
            var d = this._str(decision).toLowerCase();
            var why = this._str(reason);

            // one finding per call: lists or anything that is not a single sys_id are refused
            if (!/^[0-9a-f]{32}$/.test(fid)) {
                var one = { rule: 'DECISION', message_id: 'MSG-DECISION', message: this.DECISION_ONE_MESSAGE };
                this.rulebook.logBlocked(reqId, one, { step: 's6_results', source: 'agent', finding: fid.substring(0, 100), decision: d.substring(0, 20) });
                return this._fail(one.message, one.message_id, { rule: 'DECISION' });
            }
            if (this.FINDING_DECISIONS.indexOf(d) === -1) {
                return this._fail('Decision must be accepted, ignored or fixed.', '', { options: this.FINDING_DECISIONS.slice() });
            }

            // team = request.assignment_group (plain read after the secure request read)
            var meta = new GlideRecord(this.REQUEST_TABLE);
            var team = meta.get(reqId) ? String(meta.getValue('assignment_group') || '') : '';
            var latestRun = String(meta.getValue('latest_run') || '');
            var isAdmin = gs.hasRole('x_snc_code_graph_h.admin');
            var isLead = isAdmin || gs.hasRole('x_snc_code_graph_h.lead');
            if (!isLead || (!isAdmin && (!team || !gs.getUser().isMemberOf(team)))) {
                var deny = { rule: 'S2', message_id: 'MSG-S2', message: this.DECISION_LEAD_MESSAGE };
                this.rulebook.logBlocked(reqId, deny, { step: 's6_results', source: 'agent', finding: fid, decision: d });
                return this._fail(deny.message, deny.message_id, { rule: 'S2' });
            }
            if (!team) {
                return this._fail('This request has no assignment group, so team decisions cannot be recorded.');
            }
            if (d === 'ignored' && !why) {
                var noReason = { rule: 'DECISION', message_id: 'MSG-DECISION', message: this.DECISION_REASON_MESSAGE };
                this.rulebook.logBlocked(reqId, noReason, { step: 's6_results', source: 'agent', finding: fid, decision: d });
                return this._fail(noReason.message, noReason.message_id, { rule: 'DECISION' });
            }

            // the finding must belong to the request's latest run (plain read: engine-owned record)
            var f = new GlideRecord(this.FINDING_TABLE);
            if (!latestRun || !f.get(fid) || String(f.getValue('run') || '') !== latestRun) {
                return this._fail('This finding does not belong to the latest analysis of this request.', '', {}, [
                    { id: 'get_results', label: 'Show the results' },
                ]);
            }
            var key = String(f.getValue('finding_key') || '');
            if (!key) return this._fail('This finding has no finding key and cannot be decided.');

            var dec = new GlideRecordSecure(this.DECISION_TABLE);
            dec.initialize();
            dec.setValue('team', team);
            dec.setValue('finding_key', key);
            if (f.getValue('rule')) dec.setValue('rule', f.getValue('rule'));
            if (!f.node.nil()) {
                var artTable = String(f.node.artefact_table || '');
                var artId = String(f.node.artefact || '');
                if (artTable) dec.setValue('artefact_table', artTable);
                if (artId) dec.setValue('artefact', artId);
            }
            dec.setValue('decision', d);
            if (why) dec.setValue('reason', why.substring(0, 1000));
            dec.setValue('decided_by', gs.getUserID());
            dec.setValue('active', true);
            var decId = dec.insert();
            if (!decId) {
                var errText = this._errorMessages();
                return this._fail(errText || 'The decision could not be saved (access denied or blocked by a rule).');
            }
            decId = String(decId);

            // upsert: earlier active decisions of the same team + finding_key become inactive.
            // finding_key can contain commas: equality query plus an exact check in script, never IN.
            var old = new GlideRecord(this.DECISION_TABLE);
            old.addQuery('team', team);
            old.addQuery('active', true);
            old.addQuery('finding_key', key);
            old.addQuery('sys_id', '!=', decId);
            old.query();
            while (old.next()) {
                if (String(old.getValue('finding_key') || '') !== key) continue;
                old.setValue('active', false);
                old.update();
            }

            // engine-owned link: every finding of the latest run with this key points to the decision
            var link = new GlideRecord(this.FINDING_TABLE);
            link.addQuery('run', latestRun);
            link.addQuery('finding_key', key);
            link.query();
            while (link.next()) {
                if (String(link.getValue('finding_key') || '') !== key) continue;
                link.setValue('decision', decId);
                link.update();
            }

            var ruleId = f.rule.nil() ? '' : String(f.rule.rule_id || '');
            this.rulebook.logInteraction(
                reqId,
                'finding_decision',
                's6_results',
                '',
                { finding: fid, decision: d, reason: why.substring(0, 200) },
                'Finding ' + (ruleId || fid) + ' marked as ' + d + '.'
            );
            return this._ok(
                'Finding ' + (ruleId ? ruleId + ' ' : '') + 'marked as ' + d + ' for the team.',
                {
                    decision_sys_id: decId,
                    decision: d,
                    // T6: the key contains a normalised code line - exposed only in a field named code
                    finding_key: { code: this._codeText(key) },
                },
                [
                    { id: 'get_results', label: 'Show the results' },
                    { id: 'done', label: 'Done' },
                ]
            );
        } catch (e) {
            return this._exception('decideFinding', e);
        }
    },

    /** Request sys_id of a run (plain read; caller proved the run visible). */
    _runRequestId: function (runId) {
        var run = new GlideRecord(this.RUN_TABLE);
        return runId && run.get(runId) ? String(run.getValue('request') || '') : '';
    },

    /** '25 Nov' from a 'yyyy-MM-dd HH:mm:ss' value ('date unknown' when empty). */
    _shortDate: function (v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(this._str(v));
        if (!m) return 'date unknown';
        return parseInt(m[3], 10) + ' ' + (this.MONTHS[parseInt(m[2], 10) - 1] || m[2]);
    },

    /** Capped single-line text for a code field (engine T6 formatter when available). */
    _codeText: function (v) {
        try {
            var engine = new CGHPEngine();
            if (typeof engine._codeData === 'function') return engine._codeData(v);
        } catch (ignore) {}
        return this._str(v).replace(/\s+/g, ' ').substring(0, 200);
    },

    /** Configured log window ceiling (x_snc_code_graph_h.logs.max_window_days), 0 when unknown. */
    _maxLogWindowDays: function () {
        try {
            var v = this.settings.getEffective(null).values.log_max_window_days;
            var n = parseInt(v, 10);
            return isNaN(n) ? 0 : n;
        } catch (e) {
            return 0;
        }
    },

    /** Merge an engine envelope ({ok, message, data}) into the tool envelope. */
    _engineEnvelope: function (reqId, number, mode, res, failPrefix) {
        var d = (res && res.data) || {};
        var after = this._getRequest(reqId);
        var status = after ? after.getValue('analysis_status') : d.analysis_status || '';
        var data = {
            request_sys_id: reqId,
            number: number,
            mode: mode,
            analysis_status: status,
            run_sys_id: d.run_sys_id || '',
            status: d.status || '',
            truncated_reason: d.truncated_reason || '',
            counts: d.counts || {},
            announcements: d.announcements || [],
            pending_decision: d.pending_decision || null,
        };
        if (d.report) {
            data.report = d.report;
            data.diagram_link = this._diagramLink(reqId, data.run_sys_id);
        }
        if (!res || !res.ok) {
            return this._fail((failPrefix || '') + (res ? res.message : 'no engine result'), '', data, [
                { id: 'my_requests', label: 'Show my open requests' },
            ]);
        }
        var msg;
        var next;
        if (data.pending_decision && data.pending_decision.type === 'extension') {
            msg = 'Request ' + number + ': ' + this._extensionText(data.pending_decision);
            next = this._extensionNext(data.pending_decision);
        } else if (data.pending_decision) {
            var p = data.pending_decision;
            msg = 'Request ' + number + ': paused before jump #' + p.sequence + ' into ' + this._toText(p.to) + '.';
            next = [
                { id: 'continue', label: 'Continue into ' + this._toText(p.to) },
                { id: 'skip', label: 'Skip this jump' },
                { id: 'stop', label: 'Stop the analysis' },
            ];
        } else {
            var f = (data.counts && data.counts.findings_by_severity) || {};
            var total = (f.high || 0) + (f.medium || 0) + (f.low || 0) + (f.info || 0);
            var label = data.status === 'complete' ? 'complete' : data.status + (data.truncated_reason ? ' (' + data.truncated_reason + ')' : '');
            msg = 'Request ' + number + ': analysis ' + label + ': ' + total + ' findings (' + (f.high || 0) + ' high).';
            next = [{ id: 'get_results', label: 'Show the results' }];
        }
        return this._ok(msg, data, next);
    },

    DIAGRAM_PAGE: '/x_snc_code_graph_h_diagram.do',

    /**
     * Absolute instance URL for a path such as '/x_snc_code_graph_h_report.do?sys_id=...', so the agent can
     * show a clickable link. Base from glide.servlet.uri (e.g. https://<instance>.service-now.com/);
     * falls back to the relative path when the property is empty.
     */
    _url: function (path) {
        var p = this._str(path);
        if (!p) return '';
        var base = this._str(gs.getProperty('glide.servlet.uri', ''));
        if (!base) {
            var instance = this._str(gs.getProperty('instance_name', ''));
            if (instance) base = 'https://' + instance + '.service-now.com/';
        }
        if (!base) return p;
        if (base.charAt(base.length - 1) === '/') base = base.substring(0, base.length - 1);
        return base + (p.charAt(0) === '/' ? p : '/' + p);
    },

    /** Absolute link to the interactive diagram viewer (sys_ids only, URL-encoded). */
    _diagramLink: function (reqId, runId) {
        var url = this.DIAGRAM_PAGE + '?sysparm_request=' + encodeURIComponent(this._str(reqId));
        var run = this._str(runId);
        if (run) url += '&sysparm_run=' + encodeURIComponent(run);
        return this._url(url);
    },

    _toText: function (to) {
        if (!to) return '';
        var fn = to['function'] || '';
        return (to.artefact_name ? to.artefact_name + '.' : '') + (fn === '__body__' ? 'body' : fn ? fn + '()' : '');
    },

    /** Short text of the pending jump of a request's latest run ('' when none). */
    _pendingText: function (runId) {
        if (!runId) return '';
        var run = new GlideRecord(this.RUN_TABLE);
        if (!run.get(runId)) return '';
        var raw = run.getValue('pending_decision');
        if (!raw) return '';
        try {
            var p = JSON.parse(raw);
            if (p && p.type === 'extension') return this._extensionText(p);
            var from = p.from || {};
            var fromFn = from['function'] === '__body__' ? 'body' : from['function'] ? from['function'] + '()' : '';
            return '#' + p.sequence + ' ' + fromFn + ' L' + (from.line || 0) + ' \u2192 ' + this._toText(p.to);
        } catch (e) {
            return '';
        }
    },

    /* ================================================================ 10. my requests */

    getMyRequests: function () {
        try {
            var list = [];
            var gr = new GlideRecordSecure(this.REQUEST_TABLE);
            gr.addQuery('opened_by', gs.getUserID());
            gr.addQuery('analysis_status', 'IN', 'draft,running,awaiting_user');
            gr.orderByDesc('sys_created_on');
            gr.setLimit(this.MY_REQUESTS_CAP);
            gr.query();
            while (gr.next()) {
                var row = {
                    sys_id: gr.getUniqueValue(),
                    number: gr.getValue('number'),
                    artefact: gr.getDisplayValue('artefact'),
                    artefact_type: gr.getValue('artefact_type'),
                    analysis_status: gr.getValue('analysis_status'),
                    entry_points: this._countEntryPoints(gr.getUniqueValue()),
                };
                // Request is secure-readable (GlideRecordSecure above): show the pending jump of its run
                if (row.analysis_status === 'awaiting_user') row.pending_jump = this._pendingText(gr.getValue('latest_run'));
                list.push(row);
            }
            return this._ok(
                list.length ? list.length + ' open request(s).' : 'You have no open requests.',
                { requests: list },
                list.length
                    ? [{ id: 'review', label: 'Review a request' }, { id: 'cancel_request', label: 'Cancel a request' }]
                    : [{ id: 'list_applications', label: 'Start a new analysis' }]
            );
        } catch (e) {
            return this._exception('getMyRequests', e);
        }
    },

    /* ================================================================ 11. cancel */

    cancelRequest: function (requestSysId, reason) {
        try {
            var req = this._getRequest(requestSysId);
            if (!req) return this._requestNotFound();
            if (!this._canDrive(req)) return this._denyDrive(req.getUniqueValue(), 's4_review');
            var status = req.getValue('analysis_status');
            if (['completed', 'partial', 'truncated', 'cancelled'].indexOf(status) !== -1) {
                return this._fail('Request is already ' + status + ' and cannot be cancelled.');
            }
            var why = this._str(reason) || 'no reason given';
            req.setValue('analysis_status', 'cancelled');
            req.setValue('work_notes', 'Cancelled via agent: ' + why);
            if (!req.update()) {
                var msg = this._errorMessages();
                return this._fail('The request could not be cancelled.' + (msg ? ' ' + msg : ''));
            }
            return this._ok(
                'Request ' + req.getValue('number') + ' cancelled.',
                { request_sys_id: req.getUniqueValue(), number: req.getValue('number'), analysis_status: 'cancelled' },
                [{ id: 'list_applications', label: 'Start a new analysis' }]
            );
        } catch (e) {
            return this._exception('cancelRequest', e);
        }
    },

    /* ================================================================ helpers */

    _envelope: function (ok, message, messageId, data, nextActions) {
        return {
            ok: !!ok,
            message_id: messageId || '',
            message: message || '',
            data: data || {},
            next_actions: nextActions || [],
        };
    },

    _ok: function (message, data, nextActions) {
        return this._envelope(true, message, '', data, nextActions);
    },

    _fail: function (message, messageId, data, nextActions) {
        return this._envelope(false, message, messageId, data, nextActions);
    },

    _exception: function (method, e) {
        var text = e && e.message ? e.message : String(e);
        try {
            gs.error('Code Graph Health Scan agent tool ' + method + ' failed: ' + text);
        } catch (ignore) {}
        // O19 / T6: details go to the system log only, never to the LLM
        return this._fail('Something went wrong. Details were logged.');
    },

    _requestNotFound: function () {
        return this._fail('Request not found or no access.', '', {}, [{ id: 'my_requests', label: 'Show my open requests' }]);
    },

    _unsupportedType: function (t) {
        return this._fail(
            'Unsupported artefact type "' + t + '". Supported: ' + this.SUPPORTED_TYPES.join(', ') + '.',
            'MSG-R1',
            { supported_types: this.SUPPORTED_TYPES.slice() }
        );
    },

    _isSupported: function (t) {
        return !!t && this.SUPPORTED_TYPES.indexOf(t) !== -1 && !!this.ARTEFACT_TABLES[t];
    },

    DRIVE_MESSAGE: 'Only the analyst who owns this request (or a lead) can do this.',
    RUN_MESSAGE: 'This analysis run does not belong to the request.',

    /**
     * T8: who may drive (write / start / decide) a request the user can already see.
     * Admin and lead always; analyst only when opener or assignee. opened_by / assigned_to are read
     * with a plain GlideRecord (metadata) after the caller's secure read of the request.
     */
    _canDrive: function (reqGr) {
        if (gs.hasRole('x_snc_code_graph_h.admin') || gs.hasRole('x_snc_code_graph_h.lead')) return true;
        if (!gs.hasRole('x_snc_code_graph_h.analyst') || !reqGr) return false;
        var meta = new GlideRecord(this.REQUEST_TABLE);
        if (!meta.get(reqGr.getUniqueValue())) return false;
        var me = gs.getUserID();
        return meta.getValue('opened_by') === me || meta.getValue('assigned_to') === me;
    },

    _denyDrive: function (reqId, step) {
        var err = { rule: 'S2', message_id: 'MSG-S2', message: this.DRIVE_MESSAGE };
        if (reqId) this.rulebook.logBlocked(reqId, err, { step: step, source: 'agent' });
        return this._fail(err.message, err.message_id, { rule: 'S2' });
    },

    /** T1: the run referenced by request.latest_run must belong to that request (plain read, metadata). */
    _runBelongs: function (runId, reqId) {
        var run = new GlideRecord(this.RUN_TABLE);
        return !!runId && run.get(runId) && run.getValue('request') === String(reqId);
    },

    _denyRun: function (reqId, runId) {
        var err = { rule: 'S2', message_id: 'MSG-S2', message: this.RUN_MESSAGE };
        this.rulebook.logBlocked(reqId, err, { step: 's6_results', source: 'agent', run: runId });
        return this._fail(err.message, err.message_id, { rule: 'S2' });
    },

    _getRequest: function (requestSysId) {
        var id = this._str(requestSysId);
        if (!id) return null;
        var gr = new GlideRecordSecure(this.REQUEST_TABLE);
        return gr.get(id) ? gr : null;
    },

    /** Displayed counts above this value are shown as "100+". */
    COUNT_CAP: 100,

    /**
     * O10: artefact counts per type for several applications - one GlideAggregate COUNT per type,
     * grouped by sys_scope. NOTE (S1): GlideAggregate does not apply record ACLs, so these are
     * metadata totals (not filtered by the user's read access); they expose no field values. The
     * artefact lists themselves (listArtefacts) stay GlideRecordSecure.
     * @param {string[]} appIds
     * @returns {Object} appId -> { type: number | '100+' }
     */
    _artefactCounts: function (appIds) {
        var out = {};
        var ids = appIds || [];
        for (var a = 0; a < ids.length; a++) {
            out[ids[a]] = {};
            for (var z = 0; z < this.SUPPORTED_TYPES.length; z++) out[ids[a]][this.SUPPORTED_TYPES[z]] = 0;
        }
        if (!ids.length) return out;
        for (var i = 0; i < this.SUPPORTED_TYPES.length; i++) {
            var t = this.SUPPORTED_TYPES[i];
            var ga = new GlideAggregate(this.ARTEFACT_TABLES[t]);
            ga.addQuery('sys_scope', 'IN', ids.join(','));
            ga.addAggregate('COUNT');
            ga.groupBy('sys_scope');
            ga.query();
            while (ga.next()) {
                var scope = String(ga.getValue('sys_scope') || '');
                if (!out.hasOwnProperty(scope)) continue;
                var n = parseInt(ga.getAggregate('COUNT'), 10) || 0;
                out[scope][t] = n > this.COUNT_CAP ? this.COUNT_CAP + '+' : n;
            }
        }
        return out;
    },

    _artefactInfo: function (t, gr) {
        if (t === 'business_rule') return gr.getValue('collection') + ' · ' + gr.getValue('when');
        if (t === 'ui_action') return gr.getValue('table') || '';
        if (t === 'client_script') return gr.getValue('table') + ' · ' + gr.getValue('type');
        if (t === 'script_include') return gr.getValue('api_name') || '';
        if (t === 'script_action') return gr.getValue('event_name') || '';
        return '';
    },

    _selectedEntryPoints: function (requestId) {
        var out = [];
        var ep = new GlideRecordSecure(this.ENTRY_POINT_TABLE);
        ep.addQuery('request', requestId);
        ep.orderBy('ep_order');
        ep.setLimit(this.LIST_CAP);
        ep.query();
        while (ep.next()) {
            out.push({
                sys_id: ep.getUniqueValue(),
                field_name: ep.getValue('field_name'),
                function_name: ep.getValue('function_name') || '',
                language: ep.getValue('language'),
                role: ep.getValue('role'),
                ep_order: this._int(ep.getValue('ep_order')),
            });
        }
        return out;
    },

    _countEntryPoints: function (requestId) {
        var ga = new GlideAggregate(this.ENTRY_POINT_TABLE);
        ga.addQuery('request', requestId);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    },

    /**
     * Named functions in a script with their 1-based start line, deduplicated by name, without
     * initialize / type. O7: delegates to CGHPParser.listFunctions (same lister as the engine and R2).
     */
    _parseFunctions: function (script) {
        var out = [];
        if (!script) return out;
        var seen = {};
        var fns = new CGHPParser().listFunctions(script);
        for (var i = 0; i < fns.length; i++) {
            var name = fns[i].name;
            if (!name || seen[name] || this.EXCLUDED_FUNCTIONS.indexOf(name) !== -1) continue;
            seen[name] = true;
            out.push({ name: name, line: fns[i].line_start });
        }
        return out;
    },

    _errorMessages: function () {
        try {
            if (typeof gs.getErrorMessages === 'function') {
                var msgs = gs.getErrorMessages();
                if (msgs) {
                    var arr = [];
                    var len = msgs.size ? msgs.size() : msgs.length;
                    for (var i = 0; i < len; i++) arr.push(String(msgs.get ? msgs.get(i) : msgs[i]));
                    return arr.join(' ');
                }
            }
        } catch (e) {}
        return '';
    },

    _joinMessages: function (errors) {
        var out = [];
        for (var i = 0; i < (errors || []).length; i++) out.push(errors[i].message);
        return out.join(' ');
    },

    _toList: function (v) {
        if (!v) return [];
        var arr = Array.isArray(v) ? v : String(v).split(',');
        var out = [];
        for (var i = 0; i < arr.length; i++) {
            var s = String(arr[i]).trim().toLowerCase();
            if (s && out.indexOf(s) === -1) out.push(s);
        }
        return out;
    },

    _str: function (v) {
        return v === null || v === undefined ? '' : String(v).trim();
    },

    _int: function (v) {
        var s = this._str(v);
        if (!/^-?\d+$/.test(s)) return null;
        return parseInt(s, 10);
    },

    type: 'CGHPAgentTools',
};
