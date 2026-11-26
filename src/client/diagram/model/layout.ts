import { GTrigger } from '../types'
import { runtimeText } from './constants'
import { VEdge, VGraph, VNode } from './viewModel'
import { orderRows } from './ordering'
import { ArtefactTypeKey } from './artefactTypes'

export const MAX_TRIGGERS = 5
const GAP_X = 28,
    GROUP_GAP = 24,
    ROW_GAP = 84,
    PAD = 40,
    TRIG_H = 22,
    TRIG_GAP = 4,
    GROUP_LABEL = 20

export interface LTrigger {
    trigger: GTrigger | null
    more: number
    x: number
    y: number
    w: number
    h: number
}
export interface LNode {
    node: VNode
    x: number
    y: number
    w: number
    h: number
    totalH: number
    rank: number
    triggers: LTrigger[]
}
export interface LGroup {
    id: string
    label: string
    artType: ArtefactTypeKey | null
    x: number
    y: number
    w: number
    h: number
}
export interface LEdge {
    edge: VEdge
    path: string
    lx: number
    ly: number
    back: boolean
}
export interface Layout {
    nodes: LNode[]
    byId: Map<string, LNode>
    groups: LGroup[]
    edges: LEdge[]
    width: number
    height: number
}

function isLeaf(kind: string) {
    return ['boundary', 'unresolved', 'external', 'skipped', 'no_access'].indexOf(kind) >= 0
}

function size(n: VNode, showRuntime: boolean): { w: number; h: number } {
    if (n.kind === 'artefact') return { w: 230, h: 64 }
    if (isLeaf(n.kind)) return { w: 170, h: 46 }
    const rt = showRuntime && runtimeText(n.runtime) ? 16 : 0
    return { w: 210, h: 54 + rt }
}

export function computeLayout(g: VGraph, showRuntime: boolean): Layout {
    const rows = orderRows(g)
    const byId = new Map<string, LNode>()
    const groups: LGroup[] = []
    const rowWidths: number[] = []
    const placed: LNode[][] = rows.map((row, rank) => {
        let x = 0
        let prevArt: string | null | undefined
        return row.map((n) => {
            const s = size(n, showRuntime)
            const grp = n.kind === 'artefact' ? null : n.artefactId
            if (prevArt !== undefined) x += GAP_X + (grp !== prevArt ? GROUP_GAP : 0)
            prevArt = grp
            const shown = n.triggers.slice(0, MAX_TRIGGERS)
            const trigs: LTrigger[] = shown.map((t, i) => ({
                trigger: t,
                more: 0,
                x: 0,
                y: s.h + TRIG_GAP + i * (TRIG_H + TRIG_GAP),
                w: s.w - 16,
                h: TRIG_H,
            }))
            if (n.triggers.length > MAX_TRIGGERS) {
                trigs.push({
                    trigger: null,
                    more: n.triggers.length - MAX_TRIGGERS,
                    x: 0,
                    y: s.h + TRIG_GAP + shown.length * (TRIG_H + TRIG_GAP),
                    w: s.w - 16,
                    h: TRIG_H,
                })
            }
            const totalH = s.h + trigs.length * (TRIG_H + TRIG_GAP)
            const ln: LNode = { node: n, x, y: 0, w: s.w, h: s.h, totalH, rank, triggers: trigs }
            x += s.w
            return ln
        })
    })
    placed.forEach((r) => rowWidths.push(r.length ? r[r.length - 1].x + r[r.length - 1].w : 0))
    const maxW = Math.max(0, ...rowWidths)
    let y = PAD + GROUP_LABEL
    placed.forEach((row, r) => {
        const off = PAD + (maxW - rowWidths[r]) / 2
        const rowH = Math.max(0, ...row.map((n) => n.totalH))
        row.forEach((n) => {
            n.x += off
            n.y = y
            n.triggers.forEach((t) => {
                t.x = n.x + 16
                t.y = n.y + t.y
            })
            byId.set(n.node.id, n)
        })
        buildGroups(row, rowH, groups)
        y += rowH + ROW_GAP
    })
    const nodes = placed.flat()
    const edges = routeEdges(g.edges, byId, rankOf(nodes))
    const width = maxW + PAD * 2 + 120
    return { nodes, byId, groups, edges, width, height: y - ROW_GAP + PAD }
}

function rankOf(nodes: LNode[]) {
    const m = new Map<string, number>()
    nodes.forEach((n) => m.set(n.node.id, n.rank))
    return m
}

function buildGroups(row: LNode[], rowH: number, out: LGroup[]) {
    let i = 0
    while (i < row.length) {
        const art = row[i].node.kind === 'artefact' ? null : row[i].node.artefactId
        let j = i
        while (j + 1 < row.length && art && row[j + 1].node.artefactId === art && row[j + 1].node.kind !== 'artefact')
            j++
        if (art) {
            const a = row[i],
                b = row[j]
            out.push({
                id: `${art}:${a.rank}:${i}`,
                label: a.node.artefactName,
                artType: a.node.artType || 'other',
                x: a.x - 10,
                y: a.y - GROUP_LABEL - 2,
                w: b.x + b.w - a.x + 20,
                h: rowH + GROUP_LABEL + 12,
            })
        }
        i = j + 1
    }
}

function routeEdges(edges: VEdge[], byId: Map<string, LNode>, rank: Map<string, number>): LEdge[] {
    let backIdx = 0
    return edges
        .map((e) => {
            const a = byId.get(e.from) as LNode,
                b = byId.get(e.to) as LNode
            if (!a || !b) return null
            const forward = (rank.get(e.to) as number) > (rank.get(e.from) as number)
            if (forward) {
                const sx = a.x + a.w / 2,
                    sy = a.y + a.totalH,
                    tx = b.x + b.w / 2,
                    ty = b.y - 2
                const my = sy + Math.min(36, (ty - sy) / 2)
                const path = `M${sx},${sy} V${my} H${tx} V${ty}`
                return { edge: e, path, lx: (sx + tx) / 2, ly: my - 4, back: false }
            }
            const k = (backIdx++ % 6) * 8
            const sx = a.x + a.w,
                sy = a.y + a.h / 2,
                tx = b.x + b.w + 2,
                ty = b.y + b.h / 2
            const xr = Math.max(sx, tx) + 24 + k
            const path = `M${sx},${sy} H${xr} V${ty} H${tx}`
            return { edge: e, path, lx: xr + 4, ly: (sy + ty) / 2, back: true }
        })
        .filter(Boolean) as LEdge[]
}
