(function executeRule(current, previous) {
    // C2 - CGHP Request Defaults And Rate Limit (before insert on x_snc_code_graph_h_request)
    var rulebook = new CGHPRulebook();
    var settings = new CGHPSettings();
    var userId = current.getValue('opened_by') || gs.getUserID();
    var appId = current.getValue('application');

    // Rate limit (no request id exists yet, so the blocked attempt can only be logged to the system log)
    var rateError = rulebook.checkRateLimit(userId, appId);
    if (rateError) {
        gs.addErrorMessage(rateError.message);
        rulebook.logBlocked('', rateError, { op: 'insert', user: userId, application: appId });
        current.setAbortAction(true);
        return;
    }

    // Default assignment group from the active application team
    if (!current.getValue('assignment_group') && appId) {
        var team = new GlideRecord('x_snc_code_graph_h_app_team');
        team.addQuery('application', appId);
        team.addQuery('active', true);
        team.orderBy('sys_created_on');
        team.setLimit(1);
        team.query();
        if (team.next()) current.setValue('assignment_group', team.getValue('team'));
    }

    // Rulebook version stamp
    current.setValue('rulebook_version', rulebook.RULEBOOK_VERSION);

    // Every request starts in Draft (the start gate runs on update)
    var status = current.getValue('analysis_status');
    if (!status) {
        current.setValue('analysis_status', 'draft');
    } else if (status !== 'draft') {
        current.setValue('analysis_status', 'draft');
        gs.addInfoMessage('New analysis requests always start in Draft.');
    }

    // R7: requested limits may only be stricter - clamp to ceiling
    var eff = settings.getEffective(current);
    for (var i = 0; i < eff.refused.length; i++) {
        var r = eff.refused[i];
        current.setValue(r.field, r.ceiling);
        gs.addInfoMessage(rulebook.format('MSG-R7', { value: r.ceiling, property: r.property }));
    }
})(current, previous);
