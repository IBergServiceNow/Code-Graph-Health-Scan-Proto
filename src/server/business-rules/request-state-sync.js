(function executeRule(current, previous) {
    // C4 - CGHP Request State Sync (before insert/update on x_snc_code_graph_h_request)
    var STATE_BY_STATUS = {
        draft: '1',
        running: '2',
        awaiting_user: '-5',
        completed: '3',
        partial: '3',
        truncated: '3',
        cancelled: '4',
    };
    var status = current.getValue('analysis_status') || 'draft';
    var changed = current.isNewRecord() || !previous || (previous.getValue('analysis_status') || 'draft') !== status;
    if (!changed) return;

    var target = STATE_BY_STATUS[status];
    if (target && String(current.getValue('state')) !== target) {
        current.setValue('state', target);
    }
})(current, previous);
