(function executeRule(current, previous) {
    // C3 - CGHP Request Rulebook Guard (before update on x_snc_code_graph_h_request)
    var rulebook = new CGHPRulebook();
    var settings = new CGHPSettings();
    var requestId = current.getUniqueValue();
    var prevStatus = previous.getValue('analysis_status') || 'draft';
    var curStatus = current.getValue('analysis_status') || 'draft';
    var i;

    // a) Lock: artefact selection is frozen once the request has left Draft (R3)
    if (prevStatus !== 'draft') {
        var lockedFields = ['artefact', 'artefact_table', 'artefact_type', 'application'];
        var changed = [];
        for (i = 0; i < lockedFields.length; i++) {
            var f = lockedFields[i];
            if ((current.getValue(f) || '') !== (previous.getValue(f) || '')) changed.push(f);
        }
        if (changed.length > 0) {
            var lockError = rulebook.error('R3', 'MSG-LOCK');
            gs.addErrorMessage(lockError.message);
            rulebook.logBlocked(requestId, lockError, {
                step: 's2_artefact',
                op: 'update',
                changed_fields: changed,
                analysis_status: prevStatus,
            });
            current.setAbortAction(true);
            return;
        }
    }

    // a2) Status transitions (T5). Users - admins included - may only start (draft -> running via the
    // start gate below) or cancel. Engine transitions (awaiting_user, completed, partial, truncated,
    // resume) are accepted only while CGHPEngine has raised the engine-write flag
    // (CGHPRulebook.setEngineWrite, reset in a finally block). Final states never change.
    if (curStatus !== prevStatus) {
        var stateError = rulebook.checkTransition(prevStatus, curStatus, CGHPRulebook.isEngineWrite());
        if (stateError) {
            gs.addErrorMessage(stateError.message);
            rulebook.logBlocked(requestId, stateError, {
                step: 's5_analysis',
                op: 'update',
                from_status: prevStatus,
                to_status: curStatus,
            });
            current.setAbortAction(true);
            return;
        }
    }

    // b) R7: requested limits may only be stricter - clamp to ceiling and trace
    var eff = settings.getEffective(current);
    for (i = 0; i < eff.refused.length; i++) {
        var r = eff.refused[i];
        current.setValue(r.field, r.ceiling);
        var clampError = rulebook.error('R7', 'MSG-R7', { value: r.ceiling, property: r.property });
        gs.addInfoMessage(clampError.message);
        rulebook.logBlocked(
            requestId,
            clampError,
            { op: 'update', field: r.field, requested: r.requested, ceiling: r.ceiling, property: r.property },
            { current: current }
        );
    }

    // c) Start gate
    var leavesDraft = prevStatus === 'draft' && curStatus !== 'draft' && curStatus !== 'cancelled';
    var stateStart =
        String(previous.getValue('state')) === '1' && String(current.getValue('state')) === '2' && curStatus === 'draft';
    if (!leavesDraft && !stateStart) return;

    var result = rulebook.validateStart(current);
    if (!result.ok) {
        for (i = 0; i < result.errors.length; i++) {
            gs.addErrorMessage(result.errors[i].message);
        }
        rulebook.logBlocked(requestId, result.errors[0], {
            step: 's4_review',
            op: 'start',
            from_status: prevStatus,
            to_status: curStatus,
            message_ids: result.errors.map(function (e) {
                return e.message_id;
            }),
        });
        current.setAbortAction(true);
        return;
    }

    current.setValue('settings_snapshot', result.snapshot);
    current.setValue('rulebook_version', rulebook.RULEBOOK_VERSION);
    rulebook.logInteraction(
        requestId,
        'settings_snapshot',
        's4_review',
        'R7',
        result.snapshot,
        'Settings snapshot taken at analysis start (rulebook ' + rulebook.RULEBOOK_VERSION + ').'
    );
    rulebook.logConfigWarnings(requestId, result.warnings);
    if (curStatus === 'draft') current.setValue('analysis_status', 'running');
})(current, previous);
