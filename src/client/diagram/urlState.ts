import { ViewMode } from './types'

export interface UrlState {
    requestId: string | null
    runId: string | null
    view: ViewMode
    list: boolean
}

const VIEWS: ViewMode[] = ['full', 'hot', 'artefacts']

export function readUrl(): UrlState {
    const p = new URLSearchParams(window.location.search)
    const v = p.get('view') as ViewMode
    return {
        requestId: p.get('sysparm_request'),
        runId: p.get('sysparm_run'),
        view: VIEWS.indexOf(v) >= 0 ? v : 'full',
        list: p.get('list') === 'true',
    }
}

/** Keeps view + list mode addressable via URLSearchParams (Polaris aware). */
export function writeUrl(state: UrlState, title: string) {
    const p = new URLSearchParams(window.location.search)
    p.set('view', state.view)
    if (state.list) p.set('list', 'true')
    else p.delete('list')
    const relativePath = `${window.location.pathname}?${p.toString()}`
    if (window.self !== window.top) {
        const ce = (window as any).CustomEvent
        if (ce && typeof ce.fireTop === 'function') {
            ce.fireTop('magellanNavigator.permalink.set', { relativePath, title })
        }
    }
    window.history.replaceState({ view: state.view, list: state.list }, '', relativePath)
    document.title = title
}

export function setTitle(title: string) {
    if (window.self !== window.top) {
        const ce = (window as any).CustomEvent
        if (ce && typeof ce.fireTop === 'function') {
            ce.fireTop('magellanNavigator.permalink.set', {
                relativePath: window.location.pathname + window.location.search,
                title,
            })
        }
    }
    document.title = title
}
