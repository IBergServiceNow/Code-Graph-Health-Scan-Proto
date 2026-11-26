import { VGraph, VNode } from './viewModel'

/**
 * Groups nodes into rows by depth (compressed to consecutive ranks) and reduces edge
 * crossings with a few barycenter sweeps. Nodes of the same artefact stay contiguous
 * in a row (sorted by the artefact's mean barycenter, then the node's own barycenter).
 */
export function orderRows(g: VGraph, sweeps = 4): VNode[][] {
    const depths = Array.from(new Set(g.nodes.map((n) => n.depth))).sort((a, b) => a - b)
    const rankOfDepth = new Map(depths.map((d, i) => [d, i]))
    const rows: VNode[][] = depths.map(() => [])
    const artOrder = new Map<string, number>()
    g.nodes.forEach((n) => {
        const key = n.artefactId || n.id
        if (!artOrder.has(key)) artOrder.set(key, artOrder.size)
        rows[rankOfDepth.get(n.depth) as number].push(n)
    })
    rows.forEach((r) =>
        r.sort(
            (a, b) =>
                (artOrder.get(a.artefactId || a.id) as number) - (artOrder.get(b.artefactId || b.id) as number) ||
                a.order - b.order
        )
    )

    const up = new Map<string, string[]>(),
        down = new Map<string, string[]>()
    g.edges.forEach((e) => {
        ;(down.get(e.from) || (down.set(e.from, []).get(e.from) as string[])).push(e.to)
        ;(up.get(e.to) || (up.set(e.to, []).get(e.to) as string[])).push(e.from)
    })
    const pos = new Map<string, number>()
    const index = () => rows.forEach((r) => r.forEach((n, i) => pos.set(n.id, i)))
    index()

    const sortRow = (row: VNode[], nbrs: Map<string, string[]>) => {
        const bary = new Map<string, number>()
        row.forEach((n) => {
            const ps = (nbrs.get(n.id) || []).map((id) => pos.get(id)).filter((p) => p !== undefined) as number[]
            bary.set(n.id, ps.length ? ps.reduce((s, p) => s + p, 0) / ps.length : (pos.get(n.id) as number))
        })
        const gsum = new Map<string, { s: number; c: number }>()
        row.forEach((n) => {
            const k = n.artefactId || n.id
            const v = gsum.get(k) || { s: 0, c: 0 }
            v.s += bary.get(n.id) as number
            v.c++
            gsum.set(k, v)
        })
        const gb = (n: VNode) => {
            const v = gsum.get(n.artefactId || n.id) as { s: number; c: number }
            return v.s / v.c
        }
        row.sort(
            (a, b) => gb(a) - gb(b) || (bary.get(a.id) as number) - (bary.get(b.id) as number) || a.order - b.order
        )
        row.forEach((n, i) => pos.set(n.id, i))
    }

    for (let s = 0; s < sweeps; s++) {
        for (let r = 1; r < rows.length; r++) sortRow(rows[r], up)
        for (let r = rows.length - 2; r >= 0; r--) sortRow(rows[r], down)
    }
    index()
    return rows
}
