import { GArtefact, GEdge, GFinding, GNode, GraphData, GTrigger } from '../types'

export interface GraphIndex {
    nodes: Map<string, GNode>
    edges: Map<string, GEdge>
    triggers: Map<string, GTrigger>
    artefacts: Map<string, GArtefact>
    outEdges: Map<string, GEdge[]>
    inEdges: Map<string, GEdge[]>
    nodeFindings: Map<string, GFinding[]>
    triggerFindings: Map<string, GFinding[]>
    nodeTriggers: Map<string, GTrigger[]>
    artefactNodes: Map<string, GNode[]>
}

function push<T>(m: Map<string, T[]>, k: string | null | undefined, v: T) {
    if (!k) return
    const a = m.get(k)
    if (a) a.push(v)
    else m.set(k, [v])
}

export function indexGraph(d: GraphData): GraphIndex {
    const ix: GraphIndex = {
        nodes: new Map(d.nodes.map((n) => [n.id, n])),
        edges: new Map(d.edges.map((e) => [e.id, e])),
        triggers: new Map(d.triggers.map((t) => [t.id, t])),
        artefacts: new Map(d.artefacts.map((a) => [a.id, a])),
        outEdges: new Map(),
        inEdges: new Map(),
        nodeFindings: new Map(),
        triggerFindings: new Map(),
        nodeTriggers: new Map(),
        artefactNodes: new Map(),
    }
    const bySeq = [...d.edges].sort((a, b) => (a.seq || 0) - (b.seq || 0))
    bySeq.forEach((e) => {
        push(ix.outEdges, e.from, e)
        push(ix.inEdges, e.to, e)
    })
    d.findings.forEach((f) => {
        if (f.trigger_id) push(ix.triggerFindings, f.trigger_id, f)
        else push(ix.nodeFindings, f.node_id, f)
    })
    d.triggers.forEach((t) => push(ix.nodeTriggers, t.node_id, t))
    d.nodes.forEach((n) => push(ix.artefactNodes, n.artefact_id, n))
    return ix
}
