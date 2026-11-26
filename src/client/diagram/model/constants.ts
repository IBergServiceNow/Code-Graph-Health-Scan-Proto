import { Severity } from '../types'

/** Leaf node kinds that the "show leaves" filter controls. */
export const LEAF_KINDS: { id: string; label: string }[] = [
    { id: 'boundary', label: 'Boundary' },
    { id: 'unresolved', label: 'Unresolved' },
    { id: 'external', label: 'External' },
    { id: 'skipped', label: 'Skipped' },
    { id: 'no_access', label: 'No access' },
]

export const SEV_RANK: Record<string, number> = { high: 3, medium: 2, low: 1, info: 0 }

export const SEV_SHORT: Record<string, string> = { high: 'HIGH', medium: 'MED', low: 'LOW', info: 'INFO' }

/** HighlightedValue colours (documented values) per severity. */
export const SEV_COLOR: Record<string, 'critical' | 'warning' | 'info' | 'moderate'> = {
    high: 'critical',
    medium: 'warning',
    low: 'info',
    info: 'moderate',
}

export function worse(a: Severity | null, b: Severity | null): Severity | null {
    if (!a) return b
    if (!b) return a
    return SEV_RANK[a] >= SEV_RANK[b] ? a : b
}

export function kindLabel(kind: string): string {
    switch (kind) {
        case 'function':
            return 'Function'
        case 'field':
            return 'Field'
        case 'reused':
            return 'Reused function'
        case 'boundary':
            return 'Boundary'
        case 'unresolved':
            return 'Unresolved call'
        case 'external':
            return 'External'
        case 'skipped':
            return 'Skipped'
        case 'no_access':
            return 'No access'
        case 'artefact':
            return 'Artefact'
        case 'trigger':
            return 'Trigger point'
        default:
            return kind || 'Node'
    }
}

export function runtimeText(rt: { avg_ms?: number | null; hit_count?: number | null } | null | undefined): string {
    if (!rt || (rt.avg_ms == null && rt.hit_count == null)) return ''
    const avg = rt.avg_ms == null ? '–' : String(Math.round(rt.avg_ms))
    const runs = rt.hit_count == null ? '–' : String(rt.hit_count)
    return `\u23F1 avg ${avg} ms \u00B7 ${runs} runs`
}

export function brCount(t: { sync_br_count?: number; async_br_count?: number }): number {
    return (t.sync_br_count || 0) + (t.async_br_count || 0)
}

/** R6: how a jump was extended by the user. 'asserted' wins over 'added'. */
export function userMark(
    e: { reachability?: string; decision?: string } | null | undefined
): '' | 'added' | 'asserted' {
    if (!e) return ''
    if (e.reachability === 'user_asserted' || e.decision === 'user_asserted') return 'asserted'
    if (e.decision === 'user_add') return 'added'
    return ''
}

export function userMarkText(mark: string): string {
    return mark === 'asserted' ? 'Target provided by user' : mark === 'added' ? 'Added by user' : ''
}

export function truncate(s: string, max: number): string {
    if (!s) return ''
    return s.length > max ? s.slice(0, max - 1) + '\u2026' : s
}
