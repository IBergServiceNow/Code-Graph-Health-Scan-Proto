import { GraphData, GNode, GTrigger, Options, Runtime, Severity } from '../types'
import { SEV_RANK, userMark, worse } from './constants'
import { computeDepths } from './depth'
import { ArtefactTypeKey, typeForNode } from './artefactTypes'

/** A drawable node (graph node or merged artefact box). */
export interface VNode {
    id: string
    kind: string
    label: string
    sub: string
    artefactId: string | null
    artefactName: string
    /** Artefact type key (null for leaves without an artefact table). */
    artType: ArtefactTypeKey | null
    depth: number
    order: number
    entry: boolean
    severity: Severity | null
    findings: number
    runtime: Runtime | null
    triggers: GTrigger[]
    hot: boolean
    dim: boolean
    memberCount?: number
    userAdded?: boolean
}

export interface VEdge {
    id: string
    from: string
    to: string
    label: string
    hot: boolean
    count: number
    /** R6: '' | 'added' | 'asserted'. */
    user?: string
}

export interface VGraph {
    nodes: VNode[]
    edges: VEdge[]
}

function lines(n: GNode): string {
    if (n.line_start == null) return ''
    return n.line_end != null && n.line_end !== n.line_start
        ? `L${n.line_start}\u2013${n.line_end}`
        : `L${n.line_start}`
}

function sevVisible(sev: Severity | null, filter: Options['severity']): boolean {
    if (filter === 'all') return true
    return !!sev && SEV_RANK[sev] >= SEV_RANK[filter]
}

export function buildGraph(data: GraphData, opt: Options): VGraph {
    const depths = computeDepths(data.nodes, data.edges)
    const hotSet = new Set([...(data.hot_nodes || []), ...(data.hot_path || [])])
    const hotEdgePairs = new Set<string>()
    for (let i = 0; i + 1 < data.hot_path.length; i++) hotEdgePairs.add(data.hot_path[i] + '>' + data.hot_path[i + 1])
    const trigByNode = new Map<string, GTrigger[]>()
    data.triggers.forEach((t) => {
        if (!t.node_id) return
        const arr = trigByNode.get(t.node_id) || []
        arr.push(t)
        trigByNode.set(t.node_id, arr)
    })
    const firstSeq = new Map<string, number>()
    data.edges.forEach((e) => {
        if (e.to && (!firstSeq.has(e.to) || e.seq < (firstSeq.get(e.to) as number))) firstSeq.set(e.to, e.seq)
    })

    const keep = data.nodes.filter((n) => {
        if (opt.leaves[n.kind] === false) return false
        if (opt.view === 'hot' && !hotSet.has(n.id)) return false
        return true
    })
    const arts = new Map(data.artefacts.map((a) => [a.id, a]))
    const nodes: VNode[] = keep.map((n) => ({
        id: n.id,
        kind: n.kind,
        label: n.label || n.field_name || n.id,
        sub: [n.artefact_name, lines(n)].filter(Boolean).join(' \u00B7 '),
        artefactId: n.artefact_id,
        artefactName: n.artefact_name || '',
        artType: typeForNode(n, arts),
        depth: depths.get(n.id) ?? 0,
        order: n.entry ? -1 : (firstSeq.get(n.id) ?? 1e6),
        entry: !!n.entry,
        severity: n.worst_severity,
        findings: n.findings_count || 0,
        runtime: n.runtime,
        triggers: trigByNode.get(n.id) || [],
        hot: hotSet.has(n.id),
        dim: !sevVisible(n.worst_severity, opt.severity),
        userAdded: !!n.user_added,
    }))
    const ids = new Set(nodes.map((n) => n.id))
    const edges: VEdge[] = data.edges
        .filter((e) => e.from && e.to && ids.has(e.from) && ids.has(e.to))
        .map((e) => {
            const user = userMark(e)
            return {
                id: e.id,
                from: e.from as string,
                to: e.to as string,
                label: `#${e.seq} ${e.kind}${user ? ' \u00B7 ' + user : ''}`,
                hot: hotEdgePairs.has(e.from + '>' + e.to),
                count: 1,
                user,
            }
        })
    if (opt.view === 'artefacts') return mergeArtefacts(data, nodes, edges, opt)
    return { nodes, edges }
}

function mergeArtefacts(data: GraphData, nodes: VNode[], edges: VEdge[], opt: Options): VGraph {
    const groupOf = (n: VNode) => (n.artefactId ? 'A:' + n.artefactId : n.id)
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const groups = new Map<string, VNode>()
    nodes.forEach((n) => {
        const gid = groupOf(n)
        if (!n.artefactId) {
            groups.set(gid, n)
            return
        }
        const art = data.artefacts.find((a) => a.id === n.artefactId)
        const g = groups.get(gid)
        if (!g) {
            groups.set(gid, {
                ...n,
                id: gid,
                kind: 'artefact',
                label: art?.name || n.artefactName || 'Artefact',
                sub: art?.type_label || art?.type || '',
                memberCount: 1,
                triggers: [...n.triggers],
                runtime: null,
            })
            return
        }
        g.memberCount = (g.memberCount || 0) + 1
        g.depth = Math.min(g.depth, n.depth)
        g.order = Math.min(g.order, n.order)
        g.entry = g.entry || n.entry
        g.severity = worse(g.severity, n.severity)
        g.findings += n.findings
        g.hot = g.hot || n.hot
        g.userAdded = g.userAdded || n.userAdded
        g.triggers = g.triggers.concat(n.triggers)
    })
    groups.forEach((g) => {
        if (g.kind === 'artefact') g.dim = opt.severity !== 'all' && !sevVisible(g.severity, opt.severity)
    })
    const merged = new Map<string, VEdge>()
    edges.forEach((e) => {
        const a = groupOf(byId.get(e.from) as VNode)
        const b = groupOf(byId.get(e.to) as VNode)
        if (a === b) return
        const key = a + '>' + b
        const m = merged.get(key)
        if (m) {
            m.count++
            m.hot = m.hot || e.hot
            m.user = m.user || e.user
            m.label = `\u00D7${m.count} jumps`
        } else
            merged.set(key, {
                id: 'M:' + key,
                from: a,
                to: b,
                label: '\u00D71 jump',
                hot: e.hot,
                count: 1,
                user: e.user,
            })
    })
    merged.forEach((m) => {
        if (m.user) m.label += ` \u00B7 ${m.user}`
    })
    return { nodes: Array.from(groups.values()), edges: Array.from(merged.values()) }
}
