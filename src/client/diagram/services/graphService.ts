import { GraphData } from '../types'

export class GraphError extends Error {
    status: number
    constructor(message: string, status: number) {
        super(message)
        this.status = status
    }
}

const SYS_ID = /^[0-9a-f]{32}$/i

export function isSysId(v: string | null): v is string {
    return !!v && SYS_ID.test(v)
}

function errorMessage(body: any, status: number): string {
    const msg = body?.error?.message ?? body?.error ?? body?.result?.error
    if (typeof msg === 'string' && msg) return msg
    if (status === 403) return 'You do not have access to Code Graph Health Scan graphs.'
    if (status === 404) return 'Request not found.'
    return 'Something went wrong while loading the graph.'
}

/** GET /api/x_snc_code_graph_h/graph/request/{id}[?run=<id>] */
export async function fetchGraph(requestId: string, runId: string | null, signal?: AbortSignal): Promise<GraphData> {
    let url = `/api/x_snc_code_graph_h/graph/request/${encodeURIComponent(requestId)}`
    if (runId) url += `?run=${encodeURIComponent(runId)}`
    const res = await fetch(url, {
        method: 'GET',
        credentials: 'same-origin',
        signal,
        headers: {
            Accept: 'application/json',
            'X-UserToken': (window as any).g_ck,
        },
    })
    let body: any = null
    try {
        body = await res.json()
    } catch (e) {
        body = null
    }
    if (!res.ok) throw new GraphError(errorMessage(body, res.status), res.status)
    const data = body && body.result !== undefined ? body.result : body
    if (!data || !data.request) throw new GraphError('The graph response was empty.', res.status)
    return normalise(data)
}

function normalise(d: any): GraphData {
    return {
        ...d,
        artefacts: d.artefacts || [],
        nodes: d.nodes || [],
        edges: d.edges || [],
        triggers: d.triggers || [],
        findings: d.findings || [],
        hot_path: d.hot_path || [],
        hot_nodes: d.hot_nodes || [],
        capped: d.capped || {},
        stats: d.stats || {
            artefacts: 0,
            functions: 0,
            jumps: 0,
            trigger_points: 0,
            confirmed: 0,
            findings: { high: 0, medium: 0, low: 0, info: 0 },
        },
    }
}
