import '@servicenow/sdk/global'
import { ScriptInclude } from '@servicenow/sdk/core'

export const CGHPReportBuilder = ScriptInclude({
    $id: Now.ID['CGHPReportBuilder'],
    name: 'CGHPReportBuilder',
    apiName: 'x_snc_code_graph_h.CGHPReportBuilder',
    script: Now.include('../../server/script-includes/CGHPReportBuilder.js'),
    description:
        'Code Graph Health Scan stored report (Design Part 6): builds a frozen, versioned HTML report (cover, executive summary, top improvements, code graph, analysis by artefact, trigger points, not followed, runtime evidence, method notes) and a graph snapshot from the stored run data (CGHPEngine.getResults plus node / jump records). Every generation creates a new report version; earlier versions are never modified. Exports Markdown (with Mermaid) and PDF (PDF Generation Utilities) as attachments on the report record. Code fragments only via the engine sanitiser, always escaped.',
    accessibleFrom: 'package_private',
    clientCallable: false,
    active: true,
    mobileCallable: false,
})
