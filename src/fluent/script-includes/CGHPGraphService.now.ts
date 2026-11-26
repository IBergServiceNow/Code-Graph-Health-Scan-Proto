import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPGraphService = ScriptInclude({
    $id: Now.ID['CGHPGraphService'],
    name: 'CGHPGraphService',
    apiName: 'x_snc_code_graph_h.CGHPGraphService',
    script: Now.include('../../server/script-includes/CGHPGraphService.js'),
    description:
        'Code Graph Health Scan interactive diagram viewer data (read-only): getGraph(requestSysId, runSysId?) returns {ok, message, data} with request, run, latest frozen report, stats, artefacts, nodes, edges, trigger points with business rules, findings, runtime aggregates and the hot path (Design Part 6.5). Runs as the calling user: request visibility via GlideRecordSecure plus run ownership before engine-owned child records are read. Code fragments only via the engine sanitiser. Falls back to the frozen report graph snapshot when the run has no node records.',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
