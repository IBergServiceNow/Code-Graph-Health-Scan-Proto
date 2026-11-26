import '@servicenow/sdk/global'
import { UiAction } from '@servicenow/sdk/core'

// Client-side form links that open the interactive diagram viewer UI page in a new tab.
// isolateScript is false because the scripts need window.open (blocked in isolated client scripts).

UiAction({
    $id: Now.ID['x_snc_code_graph_h_ua_request_open_diagram'],
    table: 'x_snc_code_graph_h_request',
    name: 'Open diagram',
    actionName: 'x_snc_code_graph_h_open_diagram_request',
    hint: 'Open the interactive code graph diagram of this request in a new tab',
    active: true,
    showInsert: false,
    showUpdate: true,
    condition: '!current.isNewRecord()',
    roles: ['x_snc_code_graph_h.viewer'],
    form: {
        showLink: true,
    },
    client: {
        isClient: true,
        isUi16Compatible: true,
        onClick: 'openCodeGraphDiagramFromRequest()',
    },
    isolateScript: false,
    order: 100,
    script: `function openCodeGraphDiagramFromRequest() {
    var requestId = g_form.getUniqueValue();
    if (!requestId) return;
    var url = '/x_snc_code_graph_h_diagram.do?sysparm_request=' + encodeURIComponent(requestId);
    var w = window.open(url, '_blank');
    if (w) w.opener = null;
}`,
    messages: [],
})

UiAction({
    $id: Now.ID['x_snc_code_graph_h_ua_run_open_diagram'],
    table: 'x_snc_code_graph_h_run',
    name: 'Open diagram',
    actionName: 'x_snc_code_graph_h_open_diagram_run',
    hint: 'Open the interactive code graph diagram of this run in a new tab',
    active: true,
    showInsert: false,
    showUpdate: true,
    condition: '!current.isNewRecord()',
    roles: ['x_snc_code_graph_h.viewer'],
    form: {
        showLink: true,
    },
    client: {
        isClient: true,
        isUi16Compatible: true,
        onClick: 'openCodeGraphDiagramFromRun()',
    },
    isolateScript: false,
    order: 100,
    script: `function openCodeGraphDiagramFromRun() {
    var runId = g_form.getUniqueValue();
    var requestId = g_form.getValue('request');
    if (!runId || !requestId) {
        g_form.addErrorMessage('This run has no request, so the diagram cannot be opened.');
        return;
    }
    var url = '/x_snc_code_graph_h_diagram.do?sysparm_request=' + encodeURIComponent(requestId) +
        '&sysparm_run=' + encodeURIComponent(runId);
    var w = window.open(url, '_blank');
    if (w) w.opener = null;
}`,
    messages: [],
})

UiAction({
    $id: Now.ID['x_snc_code_graph_h_ua_report_open_diagram'],
    table: 'x_snc_code_graph_h_report',
    name: 'Open diagram',
    actionName: 'x_snc_code_graph_h_open_diagram_report',
    hint: 'Open the interactive code graph diagram of the run of this report in a new tab',
    active: true,
    showInsert: false,
    showUpdate: true,
    condition: '!current.isNewRecord()',
    roles: ['x_snc_code_graph_h.viewer'],
    form: {
        showLink: true,
    },
    client: {
        isClient: true,
        isUi16Compatible: true,
        onClick: 'openCodeGraphDiagramFromReport()',
    },
    isolateScript: false,
    order: 100,
    script: `function openCodeGraphDiagramFromReport() {
    var runId = g_form.getValue('run');
    if (!runId) {
        g_form.addErrorMessage('This report has no run, so the diagram cannot be opened.');
        return;
    }
    // Open the tab synchronously (inside the click) so popup blockers allow it, then navigate it
    // once the run's request is known (getReference reads the run with the user's ACLs).
    var w = window.open('', '_blank');
    g_form.getReference('run', function (run) {
        var requestId = run && run.request ? String(run.request) : '';
        if (!requestId) {
            if (w) w.close();
            g_form.addErrorMessage('The run of this report has no request or cannot be read.');
            return;
        }
        var url = '/x_snc_code_graph_h_diagram.do?sysparm_request=' + encodeURIComponent(requestId) +
            '&sysparm_run=' + encodeURIComponent(runId);
        if (w) {
            w.opener = null;
            w.location.href = url;
        } else {
            window.open(url, '_blank');
        }
    });
}`,
    messages: [],
})
