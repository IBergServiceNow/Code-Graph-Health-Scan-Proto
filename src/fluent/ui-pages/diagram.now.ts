import '@servicenow/sdk/global'
import { UiPage } from '@servicenow/sdk/core'
import page from '../../client/index.html'

export const diagram_page = UiPage({
    $id: Now.ID['diagram-page'],
    endpoint: 'x_snc_code_graph_h_diagram.do',
    description:
        'Code Graph Health Scan - interactive code graph diagram (React). Usage: ?sysparm_request=<request sys_id>[&sysparm_run=<run sys_id>]',
    html: page,
    direct: true,
    category: 'general',
})
