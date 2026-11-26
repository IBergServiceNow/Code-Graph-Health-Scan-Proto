var CGHPRulebook = Class.create();
CGHPRulebook.prototype = {
    initialize: function () {
        this.settings = new CGHPSettings();
        this.RULEBOOK_VERSION = this.settings.getRulebookVersion();
        this._fieldCache = {};
    },

    REQUEST_TABLE: 'x_snc_code_graph_h_request',
    ENTRY_POINT_TABLE: 'x_snc_code_graph_h_entry_point',
    INTERACTION_TABLE: 'x_snc_code_graph_h_interaction',
    RUN_TABLE: 'x_snc_code_graph_h_run',

    MESSAGES: {
        'MSG-R1': 'Every analysis starts from one specific artefact.',
        'MSG-R2': 'Pick up to {cap} named functions. "All functions" is not allowed.',
        'MSG-R3': 'Entry points must be explicit scripted fields (or named functions) of the selected artefact.',
        'MSG-R5': 'Triggered Business Rules are listed, not analysed.',
        'MSG-R6': 'I add references one at a time.',
        'MSG-R7': 'Limits can only be made stricter. Ceiling: {value} ({property}).',
        'MSG-RATE': 'Daily limit for this application reached ({n}).',
        'MSG-RUNS': 'Maximum runs for this request reached ({n}).',
        'MSG-LOCK': 'Entry points and artefact are locked once the request leaves Draft.',
        'MSG-SCOPE': 'The artefact must belong to the selected application.',
        'MSG-STATE': 'Invalid status change.',
        'MSG-STATE-ENGINE': 'This status can only be set by the analysis engine.',
    },

    /**
     * T5: allowed analysis_status transitions. Users (any non-engine write, admins included) may only
     * start (draft -> running, via the start gate) or cancel. The engine may additionally move a
     * running request to awaiting_user / completed / partial / truncated and resume awaiting_user.
     * Final states (completed, partial, truncated, cancelled) never change.
     */
    USER_TRANSITIONS: {
        draft: ['running', 'cancelled'],
        running: ['cancelled'],
        awaiting_user: ['cancelled'],
    },
    ENGINE_TRANSITIONS: {
        draft: ['running', 'cancelled'],
        running: ['awaiting_user', 'completed', 'partial', 'truncated', 'cancelled'],
        awaiting_user: ['running', 'partial', 'cancelled', 'completed', 'truncated'],
    },

    /**
     * T5: check an analysis_status change.
     * @returns {Object|null} null when allowed, else {rule, message_id, message, engine_only}
     */
    checkTransition: function (fromStatus, toStatus, isEngine) {
        var from = fromStatus || 'draft';
        var to = toStatus || 'draft';
        if (from === to) return null;
        var table = isEngine ? this.ENGINE_TRANSITIONS : this.USER_TRANSITIONS;
        if ((table[from] || []).indexOf(to) !== -1) return null;
        var engineOnly = !isEngine && (this.ENGINE_TRANSITIONS[from] || []).indexOf(to) !== -1;
        return {
            rule: 'STATE',
            message_id: 'MSG-STATE',
            message: this.format(engineOnly ? 'MSG-STATE-ENGINE' : 'MSG-STATE'),
            engine_only: engineOnly,
        };
    },

    /** artefact_type -> table (O18: single source in CGHPConstants; property kept for callers) */
    ARTEFACT_TABLES: CGHPConstants.ARTEFACT_TABLES,

    /** sys_dictionary internal types treated as scripted fields. */
    SCRIPT_FIELD_TYPES: [
        'script',
        'script_plain',
        'script_server',
        'script_client',
        'condition_string',
        'conditions',
    ],

    FUNCTION_NAME_PATTERN: /^[A-Za-z_$][\w$]*$/,
    FORBIDDEN_FUNCTION_NAMES: ['all', '*', 'any', 'every'],

    /** Default interaction step per rule / message, used when the attempt does not specify one. */
    STEP_BY_RULE: {
        R1: 's2_artefact',
        R2: 's3_fields',
        R3: 's3_fields',
        R5: 's5_analysis',
        R6: 's5_analysis',
        R7: 's4_review',
        RATE: 's1_app',
        RUNS: 's4_review',
        STATE: 's5_analysis',
    },

    /* ================================================================ messages */

    /**
     * Format a message by id, replacing {param} placeholders.
     * @param {string} id message id (e.g. 'MSG-R7')
     * @param {Object} [params]
     */
    format: function (id, params) {
        var text = this.MESSAGES[id] || id;
        params = params || {};
        return text.replace(/\{(\w+)\}/g, function (m, key) {
            return params.hasOwnProperty(key) && params[key] !== null && params[key] !== undefined
                ? String(params[key])
                : m;
        });
    },

    /** Build a rule error object {rule, message_id, message}. */
    error: function (rule, messageId, params, detail) {
        var msg = this.format(messageId, params);
        if (detail) msg += ' ' + detail;
        return { rule: rule, message_id: messageId, message: msg };
    },

    /* ================================================================ validation */

    /**
     * R1 (+ scope): request points to exactly one existing, readable artefact of the declared type.
     * @param {GlideRecord} requestGr
     * @returns {Array} errors
     */
    validateArtefact: function (requestGr) {
        var errors = [];
        if (!requestGr) {
            errors.push(this.error('R1', 'MSG-R1'));
            return errors;
        }
        var table = requestGr.getValue('artefact_table');
        var artefactId = requestGr.getValue('artefact');
        var type = requestGr.getValue('artefact_type');

        if (!table || !artefactId) {
            errors.push(this.error('R1', 'MSG-R1', null, 'Select the artefact table and the artefact.'));
            return errors;
        }
        if (!type || this.ARTEFACT_TABLES[type] !== table) {
            errors.push(
                this.error(
                    'R1',
                    'MSG-R1',
                    null,
                    'Artefact type and artefact table do not match (expected ' +
                        (type && this.ARTEFACT_TABLES[type] ? this.ARTEFACT_TABLES[type] : 'a supported type') +
                        ').'
                )
            );
            return errors;
        }

        var secure = new GlideRecordSecure(table);
        if (!secure.get(artefactId)) {
            errors.push(this.error('R1', 'MSG-R1', null, 'The artefact does not exist or you cannot read it.'));
            return errors;
        }

        // Scope check: the record-level read (S1) is already enforced above with GlideRecordSecure.
        // sys_scope is read with a plain GlideRecord because field-level ACLs on sys_metadata.sys_scope
        // can hide it from non-admin users, which made the comparison fail for valid artefacts.
        var app = String(requestGr.getValue('application') || '');
        if (app) {
            var meta = new GlideRecord(table);
            var artefactScope = meta.get(artefactId) ? String(meta.getValue('sys_scope') || '') : '';
            if (artefactScope !== app) {
                errors.push(this.error('R1', 'MSG-SCOPE'));
            }
        }
        return errors;
    },

    /**
     * R2 / R3: validate one entry point against its request and artefact.
     * @param {GlideRecord} epGr entry point (current)
     * @param {GlideRecord} requestGr parent request
     * @param {boolean} isNew true when the entry point is being inserted
     * @param {Object} [opts] { skipDraftCheck: boolean }
     * @returns {Array} errors
     */
    validateEntryPoint: function (epGr, requestGr, isNew, opts) {
        opts = opts || {};
        var errors = [];
        if (!requestGr) {
            errors.push(this.error('R3', 'MSG-R3', null, 'The entry point must belong to an analysis request.'));
            return errors;
        }

        // Lock: entry points only while the request is in Draft
        if (!opts.skipDraftCheck) {
            var status = requestGr.getValue('analysis_status') || 'draft';
            if (status !== 'draft') {
                errors.push(this.error('R3', 'MSG-LOCK'));
                return errors;
            }
        }

        var eff = this.settings.getEffective(null).values;
        var table = requestGr.getValue('artefact_table');
        var artefactId = requestGr.getValue('artefact');
        var type = requestGr.getValue('artefact_type');
        var requestId = requestGr.getUniqueValue();
        var epId = epGr.getUniqueValue();

        var fieldName = this._trim(epGr.getValue('field_name'));
        var functionName = this._trim(epGr.getValue('function_name'));

        if (!table || !artefactId) {
            errors.push(this.error('R1', 'MSG-R1', null, 'Select the artefact before adding entry points.'));
            return errors;
        }

        // R3: explicit scripted field of the artefact table
        if (!fieldName) {
            errors.push(this.error('R3', 'MSG-R3', null, 'Field name is required.'));
        } else {
            var scripted = this.getScriptFields(table);
            if (!scripted.hasOwnProperty(fieldName)) {
                errors.push(
                    this.error('R3', 'MSG-R3', null, '"' + fieldName + '" is not a scripted field of ' + table + '.')
                );
            }
        }

        var artefact = new GlideRecord(table);
        var artefactLoaded = artefact.get(artefactId);
        if (!artefactLoaded) {
            errors.push(this.error('R1', 'MSG-R1', null, 'The artefact no longer exists.'));
            return errors;
        }
        if (fieldName && errors.length === 0) {
            var fieldValue = artefact.isValidField(fieldName) ? artefact.getValue(fieldName) : '';
            if (!fieldValue || !String(fieldValue).trim()) {
                errors.push(this.error('R3', 'MSG-R3', null, 'Field "' + fieldName + '" is empty on the artefact.'));
            }
        }

        // R2: named functions only (Script Includes: mandatory)
        var isSi = type === 'script_include';
        var capParams = { cap: eff.max_functions_per_si };
        if (isSi || functionName) {
            if (!functionName) {
                errors.push(this.error('R2', 'MSG-R2', capParams, 'A function name is required for Script Includes.'));
            } else if (
                this.FORBIDDEN_FUNCTION_NAMES.indexOf(functionName.toLowerCase()) !== -1 ||
                !this.FUNCTION_NAME_PATTERN.test(functionName)
            ) {
                errors.push(this.error('R2', 'MSG-R2', capParams, '"' + functionName + '" is not a valid function name.'));
            } else if (functionName === 'initialize') {
                errors.push(this.error('R2', 'MSG-R2', capParams, '"initialize" is added automatically.'));
            } else if (isSi && !this.functionExists(artefact.getValue('script'), functionName)) {
                errors.push(
                    this.error('R2', 'MSG-R2', capParams, 'Function "' + functionName + '" was not found in the Script Include.')
                );
            }
        }

        // R3: entry point cap
        var others = this._countEntryPoints(requestId, isNew ? null : epId, false);
        if (others + 1 > eff.max_entry_points) {
            errors.push(this.error('R3', 'MSG-R3', null, 'Maximum entry points: ' + eff.max_entry_points + '.'));
        }

        // R2: function cap for Script Includes
        if (isSi && functionName) {
            var fnOthers = this._countEntryPoints(requestId, isNew ? null : epId, true);
            if (fnOthers + 1 > eff.max_functions_per_si) {
                errors.push(this.error('R2', 'MSG-R2', capParams));
            }
        }

        // R3: no duplicates
        if (fieldName) {
            var dup = new GlideRecord(this.ENTRY_POINT_TABLE);
            dup.addQuery('request', requestId);
            dup.addQuery('field_name', fieldName);
            if (functionName) dup.addQuery('function_name', functionName);
            else dup.addNullQuery('function_name');
            if (!isNew && epId) dup.addQuery('sys_id', '!=', epId);
            dup.setLimit(1);
            dup.query();
            if (dup.hasNext()) {
                errors.push(this.error('R3', 'MSG-R3', null, 'This entry point already exists on the request.'));
            }
        }

        return errors;
    },

    /**
     * Start gate: everything that must hold before the request leaves Draft.
     * @param {GlideRecord} requestGr
     * @returns {{ok: boolean, errors: Array, snapshot: string|null, warnings: Array}}
     */
    validateStart: function (requestGr) {
        var errors = this.validateArtefact(requestGr);
        var effective = this.settings.getEffective(requestGr);
        var eff = effective.values;
        var requestId = requestGr.getUniqueValue();
        var isSi = requestGr.getValue('artefact_type') === 'script_include';

        if (errors.length === 0) {
            var ep = new GlideRecord(this.ENTRY_POINT_TABLE);
            ep.addQuery('request', requestId);
            ep.orderBy('ep_order');
            ep.query();
            var count = 0;
            var fnCount = 0;
            while (ep.next()) {
                count++;
                if (this._trim(ep.getValue('function_name'))) fnCount++;
                errors = errors.concat(this.validateEntryPoint(ep, requestGr, false, { skipDraftCheck: true }));
            }
            if (count === 0) {
                errors.push(this.error('R3', 'MSG-R3', null, 'Add at least one entry point.'));
            } else if (count > eff.max_entry_points) {
                errors.push(this.error('R3', 'MSG-R3', null, 'Maximum entry points: ' + eff.max_entry_points + '.'));
            }
            if (isSi) {
                if (fnCount === 0) {
                    errors.push(
                        this.error('R2', 'MSG-R2', { cap: eff.max_functions_per_si }, 'Select at least one named function.')
                    );
                } else if (fnCount > eff.max_functions_per_si) {
                    errors.push(this.error('R2', 'MSG-R2', { cap: eff.max_functions_per_si }));
                }
            }
        }

        // R7: requested limits never above the effective ceiling
        for (var i = 0; i < effective.refused.length; i++) {
            var r = effective.refused[i];
            errors.push(this.error('R7', 'MSG-R7', { value: r.ceiling, property: r.property }));
        }

        // Runs per request
        var runs = this._count(this.RUN_TABLE, 'request', requestId);
        if (runs >= eff.max_runs_per_request) {
            errors.push(this.error('RUNS', 'MSG-RUNS', { n: eff.max_runs_per_request }));
        }

        errors = this._dedupe(errors);
        var ok = errors.length === 0;
        return {
            ok: ok,
            errors: errors,
            snapshot: ok ? this.settings.snapshot(requestGr) : null,
            warnings: effective.warnings,
        };
    },

    /**
     * Rate limit: requests opened by the user for the application today.
     * @returns {Object|null} error or null
     */
    checkRateLimit: function (userId, applicationId) {
        var max = this.settings.getEffective(null).values.max_requests_per_user_app_day;
        var ga = new GlideAggregate(this.REQUEST_TABLE);
        ga.addQuery('opened_by', userId || gs.getUserID());
        if (applicationId) ga.addQuery('application', applicationId);
        ga.addEncodedQuery('sys_created_onONToday@javascript:gs.beginningOfToday()@javascript:gs.endOfToday()');
        ga.addAggregate('COUNT');
        ga.query();
        var n = ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
        if (n >= max) return this.error('RATE', 'MSG-RATE', { n: max });
        return null;
    },

    /* ================================================================ tracing (R11) */

    /**
     * Insert an interaction (server GlideRecord, not secure).
     * @returns {string} sys_id of the interaction or ''
     */
    logInteraction: function (requestId, type, stepValue, rule, payloadObj, message) {
        if (!requestId) return '';
        var seq = 1;
        var ga = new GlideAggregate(this.INTERACTION_TABLE);
        ga.addQuery('request', requestId);
        ga.addAggregate('MAX', 'sequence');
        ga.query();
        if (ga.next()) {
            var max = parseInt(ga.getAggregate('MAX', 'sequence'), 10);
            if (!isNaN(max)) seq = max + 1;
        }
        var gr = new GlideRecord(this.INTERACTION_TABLE);
        gr.initialize();
        gr.setValue('request', requestId);
        gr.setValue('sequence', seq);
        if (type) gr.setValue('type', type);
        if (stepValue) gr.setValue('step', stepValue);
        if (rule) gr.setValue('rule', rule);
        if (payloadObj !== undefined && payloadObj !== null) {
            gr.setValue('payload', typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj));
        }
        if (message) gr.setValue('agent_message', message);
        gr.setValue('actor', gs.getUserID());
        return gr.insert() || '';
    },

    /**
     * Trace a blocked attempt and increment request.blocked_attempts.
     * @param {string} requestId
     * @param {Object} error {rule, message_id, message}
     * @param {Object} [attemptObj] what was attempted (may contain step)
     * @param {Object} [opts] { current: GlideRecord } - when the request itself is being saved (not aborted),
     *        the counter is incremented on that record instead of a separate update.
     */
    logBlocked: function (requestId, error, attemptObj, opts) {
        opts = opts || {};
        error = error || { rule: '', message_id: '', message: '' };
        attemptObj = attemptObj || {};
        if (!requestId) {
            gs.warn(
                'Code Graph Health Scan: blocked attempt without request (' +
                    error.rule + ' ' + error.message_id + '): ' + error.message + ' ' + JSON.stringify(attemptObj)
            );
            return;
        }
        var step = attemptObj.step || this.STEP_BY_RULE[error.rule] || '';
        this.logInteraction(
            requestId,
            'rule_violation_blocked',
            step,
            error.rule,
            { attempt: attemptObj, message_id: error.message_id },
            error.message
        );

        var cur = opts.current;
        if (cur && cur.getUniqueValue && cur.getUniqueValue() === String(requestId)) {
            cur.setValue('blocked_attempts', (parseInt(cur.getValue('blocked_attempts'), 10) || 0) + 1);
            return;
        }
        var req = new GlideRecord(this.REQUEST_TABLE);
        if (req.get(requestId)) {
            req.setValue('blocked_attempts', (parseInt(req.getValue('blocked_attempts'), 10) || 0) + 1);
            req.setWorkflow(false);
            req.update();
        }
    },

    /** One config_warning interaction per settings warning. */
    logConfigWarnings: function (requestId, warnings) {
        if (!requestId || !warnings) return;
        for (var i = 0; i < warnings.length; i++) {
            var w = warnings[i];
            this.logInteraction(
                requestId,
                'config_warning',
                's4_review',
                'R7',
                w,
                'Configuration warning: ' + w.property + ' (' + w.reason + '), using ' + JSON.stringify(w.used) + '.'
            );
        }
    },

    /* ================================================================ helpers */

    /**
     * Scripted fields of a table and its parent tables.
     * @returns {Object} element -> internal_type
     */
    getScriptFields: function (table) {
        if (this._fieldCache[table]) return this._fieldCache[table];
        var result = {};
        var tables = this._tableHierarchy(table);
        var dict = new GlideRecord('sys_dictionary');
        dict.addQuery('name', 'IN', tables.join(','));
        dict.addQuery('internal_type', 'IN', this.SCRIPT_FIELD_TYPES.join(','));
        dict.addNotNullQuery('element');
        dict.query();
        while (dict.next()) {
            result[dict.getValue('element')] = dict.getValue('internal_type');
        }
        this._fieldCache[table] = result;
        return result;
    },

    /**
     * True when the script defines the named function. O7: uses the same function lister as the
     * engine (CGHPParser.listFunctions), so comments and strings are ignored and both agree.
     */
    functionExists: function (script, name) {
        if (!script || !name || !this.FUNCTION_NAME_PATTERN.test(name)) return false;
        var fns = new CGHPParser().listFunctions(script);
        for (var i = 0; i < fns.length; i++) {
            if (fns[i].name === name) return true;
        }
        return false;
    },

    _tableHierarchy: function (table) {
        var tables = [];
        try {
            if (typeof GlideTableHierarchy !== 'undefined') {
                var list = new GlideTableHierarchy(table).getTables();
                for (var i = 0; i < list.length; i++) tables.push(String(list[i]));
            }
        } catch (e) {
            tables = [];
        }
        if (tables.length > 0) return tables;

        // Fallback: walk sys_db_object.super_class
        var name = table;
        var guard = 0;
        while (name && guard < 20) {
            tables.push(name);
            var obj = new GlideRecord('sys_db_object');
            obj.addQuery('name', name);
            obj.setLimit(1);
            obj.query();
            if (!obj.next()) break;
            var superId = obj.getValue('super_class');
            if (!superId) break;
            var parent = new GlideRecord('sys_db_object');
            if (!parent.get(superId)) break;
            name = parent.getValue('name');
            guard++;
        }
        return tables;
    },

    _countEntryPoints: function (requestId, excludeId, withFunctionOnly) {
        var ga = new GlideAggregate(this.ENTRY_POINT_TABLE);
        ga.addQuery('request', requestId);
        if (excludeId) ga.addQuery('sys_id', '!=', excludeId);
        if (withFunctionOnly) ga.addNotNullQuery('function_name');
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    },

    _count: function (table, field, value) {
        var ga = new GlideAggregate(table);
        ga.addQuery(field, value);
        ga.addAggregate('COUNT');
        ga.query();
        return ga.next() ? parseInt(ga.getAggregate('COUNT'), 10) || 0 : 0;
    },

    _dedupe: function (errors) {
        var seen = {};
        var out = [];
        for (var i = 0; i < errors.length; i++) {
            var k = errors[i].rule + '|' + errors[i].message;
            if (seen[k]) continue;
            seen[k] = true;
            out.push(errors[i]);
        }
        return out;
    },

    _trim: function (v) {
        return v === null || v === undefined ? '' : String(v).trim();
    },

    type: 'CGHPRulebook',
};

/*
 * T5 engine-write flag. CGHPEngine raises it around its own request updates so the guard BR
 * (same transaction) can tell engine status transitions from user ones.
 * Two mechanisms, checked in order:
 *  1. a static property on the CGHPRulebook class - works when the BR sees the same evaluated
 *     script include object as the engine (same JS context);
 *  2. a session value via gs.getSession().putClientData / getClientData (scoped GlideSession API) -
 *     used when the BR evaluates its own copy of the script include, so the static is not shared.
 * The engine always resets both in a finally block. Session client data can only be written by
 * server-side script, not by the browser. Do not initialise CGHPRulebook.engineWrite here: a
 * re-evaluation of this script include must not reset a flag raised by the engine.
 */
CGHPRulebook.ENGINE_WRITE_KEY = 'x_snc_code_graph_h.engine_write';

CGHPRulebook.setEngineWrite = function (on) {
    CGHPRulebook.engineWrite = !!on;
    try {
        gs.getSession().putClientData(CGHPRulebook.ENGINE_WRITE_KEY, on ? 'true' : '');
    } catch (e) {
        // no session (should not happen in scoped server scripts): the static flag still applies
    }
};

CGHPRulebook.isEngineWrite = function () {
    if (CGHPRulebook.engineWrite === true) return true;
    try {
        var v = gs.getSession().getClientData(CGHPRulebook.ENGINE_WRITE_KEY);
        return v !== null && v !== undefined && String(v) === 'true';
    } catch (e) {
        return false;
    }
};
