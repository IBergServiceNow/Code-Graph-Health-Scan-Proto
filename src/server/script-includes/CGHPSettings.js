var CGHPSettings = Class.create();
CGHPSettings.prototype = {
    initialize: function () {},

    PREFIX: 'x_snc_code_graph_h.',

    /** Integer properties: short key -> { property, min, max, safeDefault }. */
    BOUNDS: {
        checkpoint_every_n_jumps: { property: 'stops.checkpoint_every_n_jumps', min: 0, max: 50, safeDefault: 10 },
        max_depth: { property: 'limits.max_depth', min: 1, max: 10, safeDefault: 6 },
        max_nodes: { property: 'limits.max_nodes', min: 5, max: 150, safeDefault: 50 },
        max_functions_per_si: { property: 'limits.max_functions_per_si', min: 1, max: 5, safeDefault: 3 },
        max_entry_points: { property: 'limits.max_entry_points', min: 1, max: 5, safeDefault: 3 },
        max_boundary_extensions: { property: 'limits.max_boundary_extensions', min: 0, max: 10, safeDefault: 3 },
        max_runs_per_request: { property: 'limits.max_runs_per_request', min: 1, max: 10, safeDefault: 5 },
        max_run_seconds: { property: 'limits.max_run_seconds', min: 30, max: 900, safeDefault: 300 },
        max_requests_per_user_app_day: {
            property: 'limits.max_requests_per_user_app_day',
            min: 1,
            max: 50,
            safeDefault: 10,
        },
        suggestion_list_size: { property: 'limits.suggestion_list_size', min: 1, max: 10, safeDefault: 5 },
        log_max_window_days: { property: 'logs.max_window_days', min: 1, max: 90, safeDefault: 30 },
        log_max_sample_rows: { property: 'logs.max_sample_rows', min: 0, max: 10, safeDefault: 3 },
        baseline_max_age_days: { property: 'reuse.baseline_max_age_days', min: 1, max: 365, safeDefault: 90 },
        retention_detail_months: { property: 'retention.detail_months', min: 1, max: 36, safeDefault: 6 },
        retention_evidence_months: { property: 'retention.evidence_months', min: 1, max: 24, safeDefault: 3 },
    },

    /** Boolean properties: short key -> { property, safeDefault }. */
    BOOLEANS: {
        pause_on_internal_jump: { property: 'stops.pause_on_internal_jump', safeDefault: false },
        pause_on_loop_trigger: { property: 'stops.pause_on_loop_trigger', safeDefault: true },
        pause_on_high_finding: { property: 'stops.pause_on_high_finding', safeDefault: false },
        logs_enabled: { property: 'logs.enabled', safeDefault: true },
        cross_team_summary: { property: 'security.cross_team_summary', safeDefault: false },
        elevated_log_metrics: { property: 'security.elevated_log_metrics', safeDefault: false },
        reuse_enabled: { property: 'reuse.enabled', safeDefault: true },
        suggest_prior_assertions: { property: 'reuse.suggest_prior_assertions', safeDefault: true },
        suggest_prior_extensions: { property: 'reuse.suggest_prior_extensions', safeDefault: true },
    },

    PROFILE_PROPERTY: 'stops.profile',
    PROFILE_CHOICES: ['strict', 'balanced', 'light', 'custom'],
    PROFILE_SAFE_DEFAULT: 'strict',

    MODES_PROPERTY: 'stops.allowed_modes',
    MODE_CHOICES: ['narrated', 'step_through'],
    MODES_SAFE_DEFAULT: ['step_through'],

    LOG_SOURCES_PROPERTY: 'logs.sources',
    LOG_SOURCE_CHOICES: [
        'sys_script_pattern',
        'sys_query_pattern',
        'syslog_transaction',
        'syslog_app_scope',
        'sys_outbound_http_log',
        'sysevent',
        'syslog_cancellation',
    ],

    RULEBOOK_PROPERTY: 'rulebook.version',
    RULEBOOK_DEFAULT: '1.0',

    /** Stop profiles. custom reads the individual stops.* properties. */
    PROFILES: {
        strict: {
            narrated_allowed: false,
            pause_on_internal_jump: true,
            checkpoint_every_n_jumps: 5,
            pause_on_loop_trigger: true,
            pause_on_high_finding: true,
        },
        balanced: {
            narrated_allowed: true,
            pause_on_internal_jump: false,
            checkpoint_every_n_jumps: 10,
            pause_on_loop_trigger: true,
            pause_on_high_finding: false,
        },
        light: {
            narrated_allowed: true,
            pause_on_internal_jump: false,
            checkpoint_every_n_jumps: 20,
            pause_on_loop_trigger: false,
            pause_on_high_finding: false,
        },
    },

    /** Stops that can never be disabled by configuration. */
    FIXED_STOPS: {
        pause_on_boundary: true,
        pause_on_unresolved: true,
        pause_on_limit: true,
    },

    /** Request fields that may lower (never raise) a limit: field -> BOUNDS key. */
    REQUEST_LIMIT_FIELDS: {
        max_depth: 'max_depth',
        max_nodes: 'max_nodes',
    },

    /**
     * Resolve the effective settings.
     * @param {GlideRecord} [requestGr] optional request; its max_depth / max_nodes may only make limits stricter.
     * @returns {{values: Object, warnings: Array, refused: Array}}
     */
    getEffective: function (requestGr) {
        var result = { values: {}, warnings: [], refused: [] };
        var values = result.values;
        var key;

        for (key in this.BOUNDS) {
            if (this.BOUNDS.hasOwnProperty(key)) values[key] = this._readInteger(key, result.warnings);
        }
        for (key in this.BOOLEANS) {
            if (this.BOOLEANS.hasOwnProperty(key)) values[key] = this._readBoolean(key, result.warnings);
        }

        values.rulebook_version = this.getRulebookVersion();
        values.log_sources = this._readLogSources(result.warnings);

        // Profile
        var profile = this._readProfile(result.warnings);
        values.profile = profile;
        if (profile === 'custom') {
            values.narrated_allowed = true;
            // pause_on_* and checkpoint_every_n_jumps already read from the individual properties.
        } else {
            var p = this.PROFILES[profile];
            values.narrated_allowed = p.narrated_allowed;
            values.pause_on_internal_jump = p.pause_on_internal_jump;
            values.checkpoint_every_n_jumps = p.checkpoint_every_n_jumps;
            values.pause_on_loop_trigger = p.pause_on_loop_trigger;
            values.pause_on_high_finding = p.pause_on_high_finding;
        }

        // Allowed modes = property list intersected with profile
        var modes = this._readModes(result.warnings);
        if (!values.narrated_allowed) {
            modes = this._without(modes, 'narrated');
        }
        if (modes.length === 0) modes = this.MODES_SAFE_DEFAULT.slice();
        values.allowed_modes = modes;

        // Fixed stops
        for (key in this.FIXED_STOPS) {
            if (this.FIXED_STOPS.hasOwnProperty(key)) values[key] = this.FIXED_STOPS[key];
        }

        // Request settings: stricter only (R7)
        if (requestGr && typeof requestGr.getValue === 'function') {
            for (var field in this.REQUEST_LIMIT_FIELDS) {
                if (!this.REQUEST_LIMIT_FIELDS.hasOwnProperty(field)) continue;
                var boundKey = this.REQUEST_LIMIT_FIELDS[field];
                var requested = this._parseInt(requestGr.getValue(field));
                if (requested === null || requested < 1) continue; // not set: use effective
                var ceiling = values[boundKey];
                if (requested <= ceiling) {
                    values[boundKey] = requested;
                } else {
                    result.refused.push({
                        field: field,
                        requested: requested,
                        ceiling: ceiling,
                        property: this.PREFIX + this.BOUNDS[boundKey].property,
                    });
                }
            }
        }

        return result;
    },

    /**
     * JSON snapshot of the effective settings for a request (stored on the request at start).
     * @param {GlideRecord} requestGr
     * @returns {string}
     */
    snapshot: function (requestGr) {
        var eff = this.getEffective(requestGr);
        return JSON.stringify({
            rulebook_version: eff.values.rulebook_version,
            profile: eff.values.profile,
            values: eff.values,
            refused: eff.refused,
            warnings: eff.warnings,
            resolved_at: new GlideDateTime().getValue(),
        });
    },

    /** Rulebook version from property (default 1.0). */
    getRulebookVersion: function () {
        var raw = this._raw(this.RULEBOOK_PROPERTY);
        var v = raw === null ? '' : String(raw).trim();
        return v || this.RULEBOOK_DEFAULT;
    },

    /** Full property name for a short BOUNDS/BOOLEANS key. */
    propertyName: function (key) {
        if (this.BOUNDS[key]) return this.PREFIX + this.BOUNDS[key].property;
        if (this.BOOLEANS[key]) return this.PREFIX + this.BOOLEANS[key].property;
        return '';
    },

    /* ---------- private helpers ---------- */

    _raw: function (shortName) {
        var v = gs.getProperty(this.PREFIX + shortName);
        if (v === null || v === undefined) return null;
        return String(v);
    },

    _parseInt: function (raw) {
        if (raw === null || raw === undefined) return null;
        var s = String(raw).trim();
        if (!/^-?\d+$/.test(s)) return null;
        return parseInt(s, 10);
    },

    _warn: function (warnings, shortName, raw, used, reason) {
        warnings.push({ property: this.PREFIX + shortName, raw: raw, used: used, reason: reason });
    },

    _readInteger: function (key, warnings) {
        var b = this.BOUNDS[key];
        var raw = this._raw(b.property);
        if (raw === null || raw.trim() === '') {
            this._warn(warnings, b.property, raw, b.safeDefault, 'missing');
            return b.safeDefault;
        }
        var n = this._parseInt(raw);
        if (n === null) {
            this._warn(warnings, b.property, raw, b.safeDefault, 'invalid_type');
            return b.safeDefault;
        }
        if (n < b.min) {
            this._warn(warnings, b.property, raw, b.min, 'out_of_range');
            return b.min;
        }
        if (n > b.max) {
            this._warn(warnings, b.property, raw, b.max, 'out_of_range');
            return b.max;
        }
        return n;
    },

    _readBoolean: function (key, warnings) {
        var b = this.BOOLEANS[key];
        var raw = this._raw(b.property);
        if (raw === null || raw.trim() === '') {
            this._warn(warnings, b.property, raw, b.safeDefault, 'missing');
            return b.safeDefault;
        }
        var s = raw.trim().toLowerCase();
        if (s === 'true') return true;
        if (s === 'false') return false;
        this._warn(warnings, b.property, raw, b.safeDefault, 'invalid_type');
        return b.safeDefault;
    },

    _readProfile: function (warnings) {
        var raw = this._raw(this.PROFILE_PROPERTY);
        if (raw === null || raw.trim() === '') {
            this._warn(warnings, this.PROFILE_PROPERTY, raw, this.PROFILE_SAFE_DEFAULT, 'missing');
            return this.PROFILE_SAFE_DEFAULT;
        }
        var s = raw.trim().toLowerCase();
        if (this.PROFILE_CHOICES.indexOf(s) === -1) {
            this._warn(warnings, this.PROFILE_PROPERTY, raw, this.PROFILE_SAFE_DEFAULT, 'invalid_choice');
            return this.PROFILE_SAFE_DEFAULT;
        }
        return s;
    },

    _splitList: function (raw) {
        var out = [];
        if (raw === null) return out;
        var parts = String(raw).split(',');
        for (var i = 0; i < parts.length; i++) {
            var t = parts[i].trim().toLowerCase();
            if (t && out.indexOf(t) === -1) out.push(t);
        }
        return out;
    },

    _readModes: function (warnings) {
        var raw = this._raw(this.MODES_PROPERTY);
        var tokens = this._splitList(raw);
        var valid = [];
        var invalid = [];
        for (var i = 0; i < tokens.length; i++) {
            if (this.MODE_CHOICES.indexOf(tokens[i]) !== -1) valid.push(tokens[i]);
            else invalid.push(tokens[i]);
        }
        if (valid.length === 0) {
            this._warn(
                warnings,
                this.MODES_PROPERTY,
                raw,
                this.MODES_SAFE_DEFAULT.join(','),
                raw === null || String(raw).trim() === '' ? 'missing' : 'invalid_choice'
            );
            return this.MODES_SAFE_DEFAULT.slice();
        }
        if (invalid.length > 0) {
            this._warn(warnings, this.MODES_PROPERTY, raw, valid.join(','), 'invalid_choice');
        }
        return valid;
    },

    _readLogSources: function (warnings) {
        var raw = this._raw(this.LOG_SOURCES_PROPERTY);
        var tokens = this._splitList(raw);
        var valid = [];
        var invalid = [];
        for (var i = 0; i < tokens.length; i++) {
            if (this.LOG_SOURCE_CHOICES.indexOf(tokens[i]) !== -1) valid.push(tokens[i]);
            else invalid.push(tokens[i]);
        }
        if (valid.length === 0) {
            this._warn(
                warnings,
                this.LOG_SOURCES_PROPERTY,
                raw,
                this.LOG_SOURCE_CHOICES.join(','),
                raw === null || String(raw).trim() === '' ? 'missing' : 'invalid_choice'
            );
            return this.LOG_SOURCE_CHOICES.slice();
        }
        if (invalid.length > 0) {
            this._warn(warnings, this.LOG_SOURCES_PROPERTY, raw, valid.join(','), 'invalid_choice');
        }
        return valid;
    },

    _without: function (list, item) {
        var out = [];
        for (var i = 0; i < list.length; i++) {
            if (list[i] !== item) out.push(list[i]);
        }
        return out;
    },

    type: 'CGHPSettings',
};
