var CGHPSecurity = Class.create();
CGHPSecurity.prototype = {
    initialize: function () {},

    REQUEST_TABLE: 'x_snc_code_graph_h_request',
    RUN_TABLE: 'x_snc_code_graph_h_run',
    ADMIN_ROLE: 'x_snc_code_graph_h.admin',
    LEAD_ROLE: 'x_snc_code_graph_h.lead',
    LOCKED_STATUSES: ['completed', 'partial', 'truncated', 'cancelled'],

    /** True when the current user holds the application admin role. */
    isAdmin: function () {
        return gs.hasRole(this.ADMIN_ROLE);
    },

    /** True when the current user holds the lead role (admin contains lead). */
    isLead: function () {
        return gs.hasRole(this.LEAD_ROLE);
    },

    /**
     * Team visibility for an Analysis Request.
     * @param {GlideRecord|string} requestRef request GlideRecord, GlideElement or sys_id
     */
    canSeeRequest: function (requestRef) {
        if (this.isAdmin()) return true;
        var req = this._resolve(requestRef, this.REQUEST_TABLE);
        if (req === 'NEW') return true;
        if (!req) return false;
        return this._isTeamMemberOfRequest(req);
    },

    /** Visibility for an Analysis Run, inherited from its request. */
    canSeeRun: function (runRef) {
        if (this.isAdmin()) return true;
        var run = this._resolve(runRef, this.RUN_TABLE);
        if (!run || run === 'NEW') return false;
        var requestId = run.getValue('request');
        if (!requestId) return false;
        return this.canSeeRequest(requestId);
    },

    /** Visibility for any record that carries a 'run' reference. */
    canSeeChildOfRun: function (gr) {
        if (this.isAdmin()) return true;
        if (!gr || typeof gr.getValue !== 'function') return false;
        var runId = gr.getValue('run');
        if (!runId) return false;
        return this.canSeeRun(runId);
    },

    /** Visibility for a Triggered Business Rule (via trigger_point.run). */
    canSeeTriggeredBr: function (gr) {
        if (this.isAdmin()) return true;
        if (!gr || typeof gr.getValue !== 'function') return false;
        var triggerId = gr.getValue('trigger_point');
        if (!triggerId) return false;
        var trig = new GlideRecord('x_snc_code_graph_h_trigger');
        if (!trig.get(triggerId)) return false;
        var runId = trig.getValue('run');
        if (!runId) return false;
        return this.canSeeRun(runId);
    },

    /** Visibility for a Finding Decision: admin or member of the decision team. */
    canSeeDecision: function (gr) {
        if (this.isAdmin()) return true;
        if (!gr || typeof gr.getValue !== 'function') return false;
        var teamId = gr.getValue('team');
        if (!teamId) return false;
        return this._isMember(teamId);
    },

    /** Edit rights for a Finding Decision: lead role AND (admin or team member). */
    canEditDecision: function (gr) {
        if (!this.isLead()) return false;
        if (this.isAdmin()) return true;
        if (!gr || typeof gr.getValue !== 'function') return false;
        var teamId = gr.getValue('team');
        if (!teamId) {
            // New, unsaved decision without a team yet: allow the lead to open the form.
            return !!(gr.isNewRecord && gr.isNewRecord());
        }
        return this._isMember(teamId);
    },

    /**
     * Edit rights for an Analysis Request:
     * visible AND (admin, lead or opener) AND not in a locked status unless lead/admin.
     */
    canEditRequest: function (requestRef) {
        if (this.isAdmin()) return true;
        var req = this._resolve(requestRef, this.REQUEST_TABLE);
        if (req === 'NEW') return true;
        if (!req) return false;
        if (!this._isTeamMemberOfRequest(req)) return false;
        if (this.isLead()) return true;
        var me = gs.getUserID();
        if (req.getValue('opened_by') !== me) return false;
        var status = req.getValue('analysis_status') || 'draft';
        return this.LOCKED_STATUSES.indexOf(status) === -1;
    },

    /** Edit rights for an Entry Point: parent request is draft AND request is editable. */
    canEditEntryPoint: function (gr) {
        if (!gr || typeof gr.getValue !== 'function') return false;
        var requestId = gr.getValue('request');
        if (!requestId) return false;
        var req = new GlideRecord(this.REQUEST_TABLE);
        if (!req.get(requestId)) return false;
        if (req.getValue('analysis_status') !== 'draft') return false;
        return this.canEditRequest(req);
    },

    /* ---------- private helpers ---------- */

    _isTeamMemberOfRequest: function (req) {
        var me = gs.getUserID();
        var groupId = req.getValue('assignment_group');
        if (groupId && this._isMember(groupId)) return true;
        if (req.getValue('opened_by') === me) return true;
        if (req.getValue('assigned_to') === me) return true;
        return false;
    },

    _isMember: function (groupId) {
        if (!groupId) return false;
        return gs.getUser().isMemberOf(String(groupId));
    },

    /**
     * Resolve a GlideRecord, GlideElement or sys_id to a GlideRecord of the given table.
     * Returns 'NEW' for a new, unsaved record of that table, null when not resolvable.
     */
    _resolve: function (ref, table) {
        if (!ref) return null;
        if (typeof ref === 'object' && typeof ref.getTableName === 'function' && typeof ref.isNewRecord === 'function') {
            if (ref.isNewRecord()) return 'NEW';
            if (ref.getTableName() === table || ref.instanceOf && ref.instanceOf(table)) return ref;
        }
        var id = (typeof ref === 'object' && typeof ref.toString === 'function') ? ref.toString() : String(ref);
        if (!id || id === 'null' || id === 'undefined') return null;
        var gr = new GlideRecord(table);
        if (!gr.get(id)) return null;
        return gr;
    },

    type: 'CGHPSecurity',
};
