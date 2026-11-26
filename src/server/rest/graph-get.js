(function process(/*RESTAPIRequest*/ request, /*RESTAPIResponse*/ response) {
    var GENERIC = 'Something went wrong. Details were logged.';
    var SYS_ID = /^[0-9a-f]{32}$/;

    function send(status, body) {
        response.setContentType('application/json');
        response.setStatus(status);
        response.setBody(body);
    }

    function first(v) {
        if (v === null || v === undefined) return '';
        if (typeof v === 'object' && typeof v.length === 'number') v = v.length ? v[0] : '';
        return String(v === null || v === undefined ? '' : v).replace(/^\s+|\s+$/g, '');
    }

    try {
        if (!gs.hasRole('x_snc_code_graph_h.viewer')) {
            send(403, { error: 'You do not have access to Code Graph Health Scan graphs.' });
            return;
        }
        var requestId = first(request.pathParams.request_sys_id);
        var runId = first(request.queryParams.run);
        if (!SYS_ID.test(requestId)) {
            send(404, { error: 'Request not found.' });
            return;
        }
        if (runId && !SYS_ID.test(runId)) {
            send(400, { error: 'Invalid run parameter.' });
            return;
        }

        var result = new CGHPGraphService().getGraph(requestId, runId || null);
        if (result && result.ok) {
            send(200, result.data);
            return;
        }
        var reason = result && result.data ? result.data.reason : 'error';
        if (reason === 'not_found') send(404, { error: result.message });
        else if (reason === 'run_mismatch') send(400, { error: result.message });
        else send(500, { error: GENERIC });
    } catch (e) {
        try {
            gs.error('Code Graph Health Scan graph REST GET failed: ' + String(e));
        } catch (ignore) {}
        send(500, { error: GENERIC });
    }
})(request, response);
