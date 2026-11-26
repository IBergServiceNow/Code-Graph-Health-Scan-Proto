import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPLogCorrelator = ScriptInclude({
    $id: Now.ID['CGHPLogCorrelator'],
    name: 'CGHPLogCorrelator',
    apiName: 'x_snc_code_graph_h.CGHPLogCorrelator',
    script: Now.include('../../server/script-includes/CGHPLogCorrelator.js'),
    description:
        'Code Graph Health Scan log correlation (R9): reads aggregated runtime metrics (Slow Scripts, App Log, Slow Queries, Transactions, Outbound HTTP) only for artefacts, trigger points and external calls of the analysis graph, stores them as Runtime Evidence and marks findings confirmed / not observed / runtime only. Elevated reads only when x_snc_code_graph_h.security.elevated_log_metrics is true, each traced as an elevated_log_read interaction (R11). Metrics only, no log text or samples.',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
