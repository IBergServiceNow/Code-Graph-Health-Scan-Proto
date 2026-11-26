import { GEdge, GNode } from '../types'

/**
 * Uses server-provided depth when present; otherwise (e.g. report snapshots, depth=null)
 * derives depth by BFS from entry nodes (or nodes without incoming edges).
 */
export function computeDepths(nodes: GNode[], edges: GEdge[]): Map<string, number> {
    const out = new Map<string, number>()
    const missing: GNode[] = []
    nodes.forEach((n) => {
        if (typeof n.depth === 'number' && n.depth >= 0) out.set(n.id, n.depth)
        else missing.push(n)
    })
    if (!missing.length) return out

    const adj = new Map<string, string[]>()
    const indeg = new Map<string, number>()
    edges.forEach((e) => {
        if (!e.from || !e.to || e.kind === 'revisit') return
        const list = adj.get(e.from) || []
        list.push(e.to)
        adj.set(e.from, list)
        indeg.set(e.to, (indeg.get(e.to) || 0) + 1)
    })
    const queue: string[] = []
    nodes.forEach((n) => {
        if (out.has(n.id)) queue.push(n.id)
        else if (n.entry || !indeg.get(n.id)) {
            out.set(n.id, 0)
            queue.push(n.id)
        }
    })
    while (queue.length) {
        const id = queue.shift() as string
        const d = out.get(id) as number
        ;(adj.get(id) || []).forEach((t) => {
            if (!out.has(t)) {
                out.set(t, d + 1)
                queue.push(t)
            }
        })
    }
    let max = 0
    out.forEach((v) => {
        if (v > max) max = v
    })
    missing.forEach((n) => {
        if (!out.has(n.id)) out.set(n.id, max + 1)
    })
    return out
}
