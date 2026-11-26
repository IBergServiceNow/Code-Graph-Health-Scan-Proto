// Field helpers (per UI page guide). The graph REST endpoint returns plain values,
// but these helpers keep display/value access consistent if Table API data is added later.
export const display = (field: any): string => field?.display_value || '';
export const value = (field: any): string => field?.value || '';

/** Safe text: always returns a string for rendering (React escapes it). */
export const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
