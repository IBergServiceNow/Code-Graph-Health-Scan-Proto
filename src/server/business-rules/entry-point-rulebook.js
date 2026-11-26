(function executeRule(current, previous) {
    // C1 - CGHP Entry Point Rulebook (before insert/update on x_snc_code_graph_h_entry_point)
    var rulebook = new CGHPRulebook();
    var isNew = current.isNewRecord();
    var requestId = current.getValue('request');
    var req = new GlideRecord('x_snc_code_graph_h_request');
    var hasRequest = !!requestId && req.get(requestId);

    var errors = rulebook.validateEntryPoint(current, hasRequest ? req : null, isNew);
    if (!errors || errors.length === 0) return;

    for (var i = 0; i < errors.length; i++) {
        gs.addErrorMessage(errors[i].message);
    }
    rulebook.logBlocked(hasRequest ? requestId : '', errors[0], {
        step: 's3_fields',
        op: isNew ? 'insert' : 'update',
        table: 'x_snc_code_graph_h_entry_point',
        entry_point: current.getUniqueValue(),
        field_name: current.getValue('field_name'),
        function_name: current.getValue('function_name'),
        message_ids: errors.map(function (e) {
            return e.message_id;
        }),
    });
    current.setAbortAction(true);
})(current, previous);
