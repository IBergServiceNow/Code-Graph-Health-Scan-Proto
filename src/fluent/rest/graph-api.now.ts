import '@servicenow/sdk/global'
import { Acl, RestApi } from '@servicenow/sdk/core'
import { viewerRole } from '../security/roles.now'

/** Execute ACL for the graph REST API: authenticated users with the viewer role (or roles containing it). */
export const graphApiAcl = Acl({
    $id: Now.ID['graph_api_execute_acl'],
    type: 'rest_endpoint',
    name: 'x_snc_code_graph_h_graph_api',
    operation: 'execute',
    roles: [viewerRole],
    securityAttribute: 'user_is_authenticated',
    description: 'Code Graph Health Scan graph API: requires the x_snc_code_graph_h.viewer role.',
})

/** GET /api/x_snc_code_graph_h/graph/request/{request_sys_id}?run=<run sys_id> */
export const graphApi = RestApi({
    $id: Now.ID['graph_api'],
    name: 'Code Graph Health Scan Proto 1 Graph',
    serviceId: 'graph',
    shortDescription:
        'Read-only graph data for the Code Graph Health Scan interactive diagram viewer. Runs as the calling user.',
    consumes: 'application/json',
    produces: 'application/json',
    enforceAcl: [graphApiAcl],
    routes: [
        {
            $id: Now.ID['graph_api_get_request'],
            name: 'Get request graph',
            method: 'GET',
            path: '/request/{request_sys_id}',
            shortDescription:
                'Graph (nodes, edges, trigger points, findings, hot path) of the latest or given analysis run of a visible request.',
            script: Now.include('../../server/rest/graph-get.js'),
            authentication: true,
            authorization: true,
            produces: 'application/json',
            enforceAcl: [graphApiAcl],
            parameters: [
                {
                    $id: Now.ID['graph_api_get_request_run'],
                    name: 'run',
                    required: false,
                    shortDescription: 'Optional analysis run sys_id; defaults to the request latest run.',
                },
            ],
        },
    ],
})
