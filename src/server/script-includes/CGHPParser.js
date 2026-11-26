var CGHPParser = Class.create();
CGHPParser.prototype = {
    initialize: function () {},

    /** Words that look like `name(` / `name(...) {` but are not functions or calls. */
    KEYWORDS: {
        if: 1, for: 1, while: 1, switch: 1, catch: 1, function: 1, return: 1, with: 1, do: 1, else: 1,
        try: 1, finally: 1, new: 1, typeof: 1, instanceof: 1, var: 1, let: 1, const: 1, throw: 1,
        delete: 1, in: 1, of: 1, void: 1, await: 1, yield: 1, case: 1, default: 1, this: 1, super: 1,
    },

    /** T9: keywords after which a `/` starts a regex literal (not a division). */
    REGEX_KEYWORDS: {
        return: 1, typeof: 1, instanceof: 1, in: 1, of: 1, new: 1, delete: 1, void: 1, throw: 1,
        case: 1, do: 1, else: 1, yield: 1, await: 1,
    },

    /** Constructors / namespaces that are never Script Includes. */
    BUILTINS: {
        Date: 1, Array: 1, Object: 1, RegExp: 1, Error: 1, TypeError: 1, RangeError: 1, SyntaxError: 1,
        JSON: 1, Class: 1, Math: 1, String: 1, Number: 1, Boolean: 1, Function: 1, Promise: 1, Map: 1,
        Set: 1, WeakMap: 1, WeakSet: 1, Symbol: 1, Packages: 1, XMLDocument: 1, XMLDocument2: 1,
        GlideAjax: 1, GlideRecord: 1, GlideRecordSecure: 1, GlideAggregate: 1, GlideDateTime: 1,
        GlideDate: 1, GlideTime: 1, GlideDuration: 1, GlideSystem: 1, GlideElement: 1, GlideUser: 1,
        GlideDigest: 1, GlideTableHierarchy: 1, GlideFilter: 1, GlideEmailOutbound: 1, GlideSysAttachment: 1,
        GlideQuery: 1, GlideSchedule: 1, GlideStringUtil: 1, GlideHTTPRequest: 1, GlideScopedEvaluator: 1,
        AbstractAjaxProcessor: 1,
    },

    GLIDE_CLASSES: { GlideRecord: 1, GlideRecordSecure: 1, GlideAggregate: 1 },

    DB_OP_MAP: {
        insert: 'insert',
        update: 'update',
        deleteRecord: 'delete',
        query: 'query',
        get: 'get',
        updateMultiple: 'update_multiple',
        deleteMultiple: 'delete_multiple',
        getRowCount: 'row_count',
    },

    /* ================================================================ public API */

    /**
     * Heuristic parse of a script into an IR (pure, no DB access).
     * @param {string} script
     * @param {string} [language] 'server' (default) | 'client'
     * @returns {Object} IR
     */
    parse: function (script, language) {
        var src = script === null || script === undefined ? '' : String(script);
        var view = this._codeView(src);
        var ctx = {
            src: src,
            code: view.code,
            lineStarts: view.lineStarts,
            stringAt: {},
            depth: this._depthMap(view.code),
        };
        for (var i = 0; i < view.strings.length; i++) ctx.stringAt[view.strings[i].start] = view.strings[i];

        var ir = {
            language: language === 'client' ? 'client' : 'server',
            source: src,
            lines: src.split('\n'),
            line_count: view.lineStarts.length,
            strings: view.strings,
            functions: [],
            loops: [],
            glide_vars: [],
            db_ops: [],
            references: [],
            patterns: [],
            parent_class: '',
        };

        this._findFunctions(ctx, ir);
        this._findParentClass(ctx, ir);
        this._findLoops(ctx, ir);
        this._findGlideVars(ctx, ir);
        this._findDbOps(ctx, ir);
        this._findReferences(ctx, ir);
        this._findPatterns(ctx, ir);

        // Pseudo function covering the whole script (BR / UI action / script action bodies)
        ir.functions.push({
            name: '__body__',
            owner: 'global',
            line_start: 1,
            line_end: ir.line_count,
            start: 0,
            body_start: 0,
            end: Math.max(src.length - 1, 0),
        });
        return ir;
    },

    /**
     * O7: the single function lister used by the parser, the rulebook (R2) and the agent tools.
     * Real functions only (the '__body__' pseudo function is excluded, 'initialize' is kept).
     * @param {string} script
     * @returns {Array} [{name, line_start, line_end, owner}] in source order
     */
    listFunctions: function (script) {
        var ir = this.parse(script);
        var out = [];
        for (var i = 0; i < ir.functions.length; i++) {
            var f = ir.functions[i];
            if (f.name === '__body__') continue;
            out.push({ name: f.name, line_start: f.line_start, line_end: f.line_end, owner: f.owner });
        }
        return out;
    },

    /**
     * Range of a function (or '__body__') in the IR.
     * @returns {{name, line_start, line_end, start, end}|null}
     */
    sliceFor: function (ir, functionName) {
        if (!ir) return null;
        var name = functionName || '__body__';
        var found = null;
        for (var i = 0; i < ir.functions.length; i++) {
            var f = ir.functions[i];
            if (f.name !== name) continue;
            // Prefer class methods for Script Includes, otherwise first match
            if (!found || (f.owner === 'class' && found.owner !== 'class')) found = f;
        }
        if (!found) return null;
        return { name: found.name, line_start: found.line_start, line_end: found.line_end, start: found.start, end: found.end };
    },

    /** Items (with .pos) inside a range from sliceFor. */
    filterToRange: function (items, range) {
        var out = [];
        if (!items || !range) return out;
        for (var i = 0; i < items.length; i++) {
            if (items[i].pos >= range.start && items[i].pos <= range.end) out.push(items[i]);
        }
        return out;
    },

    /** Source text of a slice. */
    sliceText: function (ir, range) {
        if (!ir || !range) return '';
        return ir.source.substring(range.start, range.end + 1);
    },

    /** True when the IR declares a real function with this name. */
    hasFunction: function (ir, name) {
        if (!ir || !name || name === '__body__') return false;
        for (var i = 0; i < ir.functions.length; i++) {
            if (ir.functions[i].name === name && ir.functions[i].owner !== 'pseudo') return true;
        }
        return false;
    },

    /** True when the 1-based line is inside any loop body. */
    inLoop: function (ir, line) {
        if (!ir) return false;
        for (var i = 0; i < ir.loops.length; i++) {
            if (line >= ir.loops[i].line_start && line <= ir.loops[i].line_end) return true;
        }
        return false;
    },

    /** Trimmed source line (1-based). */
    lineText: function (ir, line) {
        if (!ir || !line || line < 1 || line > ir.lines.length) return '';
        return String(ir.lines[line - 1]).trim();
    },

    /** SHA-256 hex via GlideDigest when available, else a deterministic 32-bit hash. */
    fingerprint: function (text) {
        var s = text === null || text === undefined ? '' : String(text);
        try {
            if (typeof GlideDigest !== 'undefined') {
                var hex = new GlideDigest().getSHA256Hex(s);
                if (hex) return String(hex).toLowerCase();
            }
        } catch (e) {
            // fall through to simple hash
        }
        var h = 0x811c9dc5;
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
        }
        return 'fnv32-' + ('00000000' + h.toString(16)).slice(-8);
    },

    /* ================================================================ pre-pass */

    /**
     * Code view: comments and string/regex contents blanked with spaces (positions and line breaks kept),
     * plus the list of string literals {start, end, value, quote}. start = index of the opening quote.
     * T9: the code inside template `${ ... }` interpolations is kept (only the template text is blanked).
     */
    _codeView: function (src) {
        var out = [];
        var strings = [];
        var lineStarts = [0];
        var n = src.length;
        var i = 0;
        var lastSig = '';
        var ch;
        // T9: template nesting. {kind:'tpl', start, val, interp} = inside template text,
        // {kind:'interp', depth} = inside the code of a `${ ... }` interpolation (code is kept).
        var stack = [];
        var top;
        while (i < n) {
            var c = src.charAt(i);
            var nx = src.charAt(i + 1);
            top = stack.length ? stack[stack.length - 1] : null;

            // Template literal text: blanked, `${` switches back to code mode
            if (top && top.kind === 'tpl') {
                if (c === '\\') {
                    out.push(' ');
                    if (i + 1 < n) {
                        top.val.push(nx);
                        if (nx === '\n') {
                            out.push('\n');
                            lineStarts.push(i + 2);
                        } else {
                            out.push(' ');
                        }
                    }
                    i += 2;
                    continue;
                }
                if (c === '`') {
                    out.push('`');
                    stack.pop();
                    strings.push({
                        start: top.start,
                        end: i,
                        value: top.interp ? src.substring(top.start + 1, i) : top.val.join(''),
                        quote: '`',
                    });
                    lastSig = '`';
                    i++;
                    continue;
                }
                if (c === '$' && nx === '{') {
                    out.push('$', '{');
                    top.interp = true;
                    stack.push({ kind: 'interp', depth: 0 });
                    lastSig = '{';
                    i += 2;
                    continue;
                }
                if (c === '\n') {
                    out.push('\n');
                    lineStarts.push(i + 1);
                } else {
                    out.push(' ');
                }
                top.val.push(c);
                i++;
                continue;
            }

            if (c === '\n') {
                out.push('\n');
                lineStarts.push(i + 1);
                i++;
                continue;
            }
            // Line comment
            if (c === '/' && nx === '/') {
                while (i < n && src.charAt(i) !== '\n') {
                    out.push(' ');
                    i++;
                }
                continue;
            }
            // Block comment
            if (c === '/' && nx === '*') {
                out.push(' ', ' ');
                i += 2;
                while (i < n && !(src.charAt(i) === '*' && src.charAt(i + 1) === '/')) {
                    if (src.charAt(i) === '\n') {
                        out.push('\n');
                        lineStarts.push(i + 1);
                    } else {
                        out.push(' ');
                    }
                    i++;
                }
                if (i < n) {
                    out.push(' ', ' ');
                    i += 2;
                }
                continue;
            }
            // Template literal start (text handled by the template mode above)
            if (c === '`') {
                stack.push({ kind: 'tpl', start: i, val: [], interp: false });
                out.push('`');
                i++;
                continue;
            }
            // String literal
            if (c === '"' || c === "'") {
                var start = i;
                var val = [];
                out.push(c);
                i++;
                while (i < n) {
                    ch = src.charAt(i);
                    if (ch === '\\') {
                        out.push(' ');
                        if (i + 1 < n) {
                            var esc = src.charAt(i + 1);
                            val.push(esc);
                            if (esc === '\n') {
                                out.push('\n');
                                lineStarts.push(i + 2);
                            } else {
                                out.push(' ');
                            }
                        }
                        i += 2;
                        continue;
                    }
                    if (ch === c) break;
                    if (ch === '\n') break; // unterminated normal string
                    val.push(ch);
                    out.push(' ');
                    i++;
                }
                var end = i;
                if (i < n && src.charAt(i) === c) {
                    out.push(c);
                    i++;
                }
                strings.push({ start: start, end: end, value: val.join(''), quote: c });
                lastSig = c;
                continue;
            }
            // Regex literal (T9: decided by the previous token, see _regexAllowed)
            if (c === '/' && this._regexAllowed(lastSig, out)) {
                out.push('/');
                i++;
                var inClass = false;
                while (i < n) {
                    ch = src.charAt(i);
                    if (ch === '\n') break;
                    if (ch === '\\') {
                        out.push(' ');
                        if (i + 1 < n && src.charAt(i + 1) !== '\n') {
                            out.push(' ');
                            i += 2;
                        } else {
                            i++;
                        }
                        continue;
                    }
                    if (ch === '[') inClass = true;
                    else if (ch === ']') inClass = false;
                    else if (ch === '/' && !inClass) break;
                    out.push(' ');
                    i++;
                }
                if (i < n && src.charAt(i) === '/') {
                    out.push('/');
                    i++;
                }
                lastSig = '/';
                continue;
            }
            // Braces inside a `${ ... }` interpolation: the matching '}' returns to template text
            if (top && top.kind === 'interp') {
                if (c === '{') {
                    top.depth++;
                } else if (c === '}') {
                    if (top.depth === 0) {
                        stack.pop();
                        out.push('}');
                        i++;
                        continue;
                    }
                    top.depth--;
                }
            }
            out.push(c);
            if (c !== ' ' && c !== '\t' && c !== '\r') lastSig = c;
            i++;
        }
        // Unterminated template literals
        for (var t = stack.length - 1; t >= 0; t--) {
            if (stack[t].kind !== 'tpl') continue;
            strings.push({ start: stack[t].start, end: n, value: src.substring(stack[t].start + 1, n), quote: '`' });
        }
        strings.sort(function (a, b) {
            return a.start - b.start;
        });
        return { code: out.join(''), strings: strings, lineStarts: lineStarts };
    },

    /**
     * T9: previous-token check for `/`. A regex may start at the beginning, after an operator /
     * punctuation, or after a keyword such as `return` or `typeof`. After an identifier, a number,
     * `)`, `]` or a string it is a division.
     * @param {string} lastSig last significant code character
     * @param {Array} out code view emitted so far (one character per element)
     */
    _regexAllowed: function (lastSig, out) {
        if (lastSig === '' || '(,=:[!&|?{};+-*%<>~^'.indexOf(lastSig) !== -1) return true;
        if (!/[\w$]/.test(lastSig)) return false;
        var k = out.length - 1;
        while (k >= 0 && /\s/.test(out[k])) k--;
        var end = k;
        while (k >= 0 && /[\w$]/.test(out[k])) k--;
        if (k >= 0 && out[k] === '.') return false; // property access such as x.return
        var word = out.slice(k + 1, end + 1).join('');
        return this.REGEX_KEYWORDS.hasOwnProperty(word);
    },

    /** depth[i] = brace depth before character i of the code view. */
    _depthMap: function (code) {
        var depth = [];
        var d = 0;
        for (var i = 0; i < code.length; i++) {
            depth.push(d);
            var c = code.charAt(i);
            if (c === '{') d++;
            else if (c === '}' && d > 0) d--;
        }
        return depth;
    },

    /* ================================================================ structure */

    _findFunctions: function (ctx, ir) {
        var self = this;
        var code = ctx.code;
        var seen = {};
        var re, m, ni;

        function add(name, owner, nameIdx, parenIdx) {
            var closeP = self._matchClose(code, parenIdx, '(', ')');
            if (closeP < 0) return;
            addBody(name, owner, nameIdx, self._skipWs(code, closeP + 1));
        }

        // T9: arrow function starting at k: [async] (args) => {  or  [async] arg => {
        function addArrow(name, owner, nameIdx, k) {
            k = self._skipWs(code, k);
            if (/^async\s/.test(code.substr(k, 6))) k = self._skipWs(code, k + 5);
            if (code.charAt(k) === '(') {
                var cp = self._matchClose(code, k, '(', ')');
                if (cp < 0) return;
                k = self._skipWs(code, cp + 1);
            } else {
                var id = /^[A-Za-z_$][\w$]*/.exec(code.substr(k, 200));
                if (!id) return;
                k = self._skipWs(code, k + id[0].length);
            }
            if (code.substr(k, 2) !== '=>') return;
            addBody(name, owner, nameIdx, self._skipWs(code, k + 2)); // expression-bodied arrows are ignored
        }

        function addBody(name, owner, nameIdx, b) {
            if (code.charAt(b) !== '{' || seen[b]) return;
            seen[b] = true;
            var e = self._matchClose(code, b, '{', '}');
            if (e < 0) e = code.length - 1;
            ir.functions.push({
                name: name,
                owner: owner,
                line_start: self._lineOf(ctx, nameIdx),
                line_end: self._lineOf(ctx, e),
                start: nameIdx,
                body_start: b,
                end: e,
            });
        }

        // name: function(
        re = /(^|[^\w$.])([A-Za-z_$][\w$]*)\s*:\s*function\b[^(]*\(/g;
        while ((m = re.exec(code)) !== null) {
            ni = m.index + m[1].length;
            add(m[2], 'class', ni, m.index + m[0].length - 1);
        }

        // name = function(   /   X.prototype.name = function(   /   this.name = function(
        re = /(^|[^\w$.])((?:[A-Za-z_$][\w$]*\s*\.\s*)*[A-Za-z_$][\w$]*)\s*=\s*function\b[^(]*\(/g;
        while ((m = re.exec(code)) !== null) {
            ni = m.index + m[1].length;
            var full = m[2].replace(/\s+/g, '');
            var parts = full.split('.');
            var owner = parts.length > 1 ? 'class' : ctx.depth[ni] === 0 ? 'global' : 'local';
            add(parts[parts.length - 1], owner, ni, m.index + m[0].length - 1);
        }

        // function name(
        re = /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/g;
        while ((m = re.exec(code)) !== null) {
            add(m[1], ctx.depth[m.index] === 0 ? 'global' : 'local', m.index, m.index + m[0].length - 1);
        }

        // method shorthand at statement start: name(...) {
        re = /(^|[;{}\n,])[ \t]*([A-Za-z_$][\w$]*)[ \t]*\(/g;
        while ((m = re.exec(code)) !== null) {
            if (this.KEYWORDS.hasOwnProperty(m[2])) continue;
            var parenIdx = m.index + m[0].length - 1;
            ni = parenIdx - m[2].length;
            while (ni > 0 && code.substr(ni, m[2].length) !== m[2]) ni--;
            add(m[2], 'class', ni, parenIdx);
            re.lastIndex = parenIdx; // allow overlapping statement starts
        }

        // T9 arrows: name = (...) => {  /  name = arg => {  /  const|let|var name = ... => {  /  X.y = ... => {
        re = /(^|[^\w$.])((?:[A-Za-z_$][\w$]*\s*\.\s*)*[A-Za-z_$][\w$]*)\s*=(?![=>])/g;
        while ((m = re.exec(code)) !== null) {
            ni = m.index + m[1].length;
            var aParts = m[2].replace(/\s+/g, '').split('.');
            var aOwner = aParts.length > 1 ? 'class' : ctx.depth[ni] === 0 ? 'global' : 'local';
            addArrow(aParts[aParts.length - 1], aOwner, ni, m.index + m[0].length);
        }

        // T9 arrows as object properties: name: (...) => {
        re = /(^|[^\w$.])([A-Za-z_$][\w$]*)\s*:/g;
        while ((m = re.exec(code)) !== null) {
            if (this.KEYWORDS.hasOwnProperty(m[2])) continue;
            addArrow(m[2], 'class', m.index + m[1].length, m.index + m[0].length);
        }

        ir.functions.sort(function (a, b) {
            return a.start - b.start;
        });
    },

    /**
     * T9: `X.prototype = Object.extendsObject(Parent, { ... })`. The methods of the object literal are
     * already found as class methods by the `name: function(` / shorthand / arrow patterns; this records
     * the parent so callers can resolve inherited this.calls later.
     */
    _findParentClass: function (ctx, ir) {
        var m = /(^|[^\w$.])([A-Za-z_$][\w$]*)\s*\.\s*prototype\s*=\s*Object\s*\.\s*extendsObject\s*\(\s*((?:[A-Za-z_$][\w$]*\s*\.\s*)*[A-Za-z_$][\w$]*)\s*,/.exec(
            ctx.code
        );
        ir.parent_class = m ? m[3].replace(/\s+/g, '') : '';
    },

    _findLoops: function (ctx, ir) {
        var code = ctx.code;
        var re, m, b, e;

        // for ( / while (
        re = /(^|[^\w$.])(for|while)\s*\(/g;
        while ((m = re.exec(code)) !== null) {
            var kwIdx = m.index + m[1].length;
            var paren = m.index + m[0].length - 1;
            var closeP = this._matchClose(code, paren, '(', ')');
            if (closeP < 0) continue;
            b = this._skipWs(code, closeP + 1);
            // do { ... } while (cond);  -> the tail is not a loop of its own
            if (m[2] === 'while' && this._prevNonWs(code, kwIdx - 1) === '}' && code.charAt(b) === ';') continue;
            if (code.charAt(b) === '{') {
                e = this._matchClose(code, b, '{', '}');
            } else {
                e = code.indexOf(';', b);
            }
            if (e < 0) e = code.length - 1;
            ir.loops.push({
                kind: m[2],
                line_start: this._lineOf(ctx, kwIdx),
                line_end: this._lineOf(ctx, e),
                start: b,
                end: e,
            });
        }

        // do {
        re = /(^|[^\w$.])do\s*\{/g;
        while ((m = re.exec(code)) !== null) {
            b = m.index + m[0].length - 1;
            e = this._matchClose(code, b, '{', '}');
            if (e < 0) e = code.length - 1;
            ir.loops.push({
                kind: 'do',
                line_start: this._lineOf(ctx, m.index + m[1].length),
                line_end: this._lineOf(ctx, e),
                start: b,
                end: e,
            });
        }

        // .forEach(
        re = /\.\s*forEach\s*\(/g;
        while ((m = re.exec(code)) !== null) {
            b = m.index + m[0].length - 1;
            e = this._matchClose(code, b, '(', ')');
            if (e < 0) e = code.length - 1;
            ir.loops.push({
                kind: 'forEach',
                line_start: this._lineOf(ctx, m.index),
                line_end: this._lineOf(ctx, e),
                start: b,
                end: e,
            });
        }
    },

    _findGlideVars: function (ctx, ir) {
        var code = ctx.code;
        var re = /(^|[^\w$.])([A-Za-z_$][\w$]*)\s*=\s*new\s+(?:global\s*\.\s*)?(GlideRecordSecure|GlideRecord|GlideAggregate)\s*\(\s*/g;
        var m;
        while ((m = re.exec(code)) !== null) {
            var ni = m.index + m[1].length;
            var s = ctx.stringAt[m.index + m[0].length];
            ir.glide_vars.push({
                var: m[2],
                cls: m[3],
                table: s ? s.value : '',
                line: this._lineOf(ctx, ni),
                pos: ni,
                has_filter: false,
                has_limit: false,
                set_workflow_false_lines: [],
                set_workflow_false_pos: [],
            });
        }

        // Per declaration: calls on the variable until it is re-declared
        for (var i = 0; i < ir.glide_vars.length; i++) {
            var v = ir.glide_vars[i];
            var regionEnd = code.length;
            for (var j = i + 1; j < ir.glide_vars.length; j++) {
                if (ir.glide_vars[j].var === v.var) {
                    regionEnd = ir.glide_vars[j].pos;
                    break;
                }
            }
            var region = code.substring(v.pos, regionEnd);
            var name = this._escape(v.var);
            v.has_filter = new RegExp(
                '(^|[^\\w$.])' + name + '\\s*\\.\\s*(addQuery|addEncodedQuery|addActiveQuery|addNullQuery|addNotNullQuery|addOrCondition|get)\\s*\\('
            ).test(region);
            v.has_limit = new RegExp('(^|[^\\w$.])' + name + '\\s*\\.\\s*(setLimit|chooseWindow)\\s*\\(').test(region);
            var wf = new RegExp('(^|[^\\w$.])' + name + '\\s*\\.\\s*setWorkflow\\s*\\(\\s*false\\s*\\)', 'g');
            var wm;
            while ((wm = wf.exec(region)) !== null) {
                var p = v.pos + wm.index + wm[1].length;
                v.set_workflow_false_pos.push(p);
                v.set_workflow_false_lines.push(this._lineOf(ctx, p));
            }
        }
    },

    _findDbOps: function (ctx, ir) {
        var code = ctx.code;
        var re = /(^|[^\w$.])([A-Za-z_$][\w$]*)\s*\.\s*(insert|update|deleteRecord|query|get|updateMultiple|deleteMultiple|getRowCount)\s*\(/g;
        var m;
        while ((m = re.exec(code)) !== null) {
            var ni = m.index + m[1].length;
            var name = m[2];
            var declIndex = this._declFor(ir, name, ni);
            if (declIndex < 0 && name !== 'current') continue; // only Glide variables and current
            ir.db_ops.push({
                line: this._lineOf(ctx, ni),
                var: name,
                var_index: declIndex,
                table: declIndex >= 0 ? ir.glide_vars[declIndex].table : '',
                op: this.DB_OP_MAP[m[3]],
                in_loop: this._inLoopPos(ir, ni),
                pos: ni,
            });
        }
    },

    _findReferences: function (ctx, ir) {
        var code = ctx.code;
        var src = ctx.src;
        var re, m, ni, s, i;
        var self = this;

        function push(kind, pos, target, method, endIdx) {
            var line = self._lineOf(ctx, pos);
            var expr = endIdx > pos ? src.substring(pos, endIdx + 1) : self.lineText(ir, line);
            ir.references.push({
                line: line,
                kind: kind,
                target_name: target || '',
                method_name: method || '',
                expression: String(expr).replace(/\s+/g, ' ').trim().substring(0, 1000),
                in_loop: self._inLoopPos(ir, pos),
                pos: pos,
            });
        }

        // Dynamic construction: new this[...] / new global[...] / new window[...] / new (...)
        re = /(^|[^\w$.])new\s*(?:(?:this|global|window)\s*\[|\()/g;
        while ((m = re.exec(code)) !== null) {
            push('dynamic', m.index + m[1].length, '', '', -1);
        }

        // new (scope.)Name(  -> si_new / rest_message
        re = /(^|[^\w$.])new\s+([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*\(/g;
        while ((m = re.exec(code)) !== null) {
            ni = m.index + m[1].length;
            var full = m[2].replace(/\s+/g, '');
            var parts = full.split('.');
            var first = parts[0];
            var last = parts[parts.length - 1];
            var paren = m.index + m[0].length - 1;
            var closeP = this._matchClose(code, paren, '(', ')');
            if (first === 'sn_ws' && (last === 'RESTMessageV2' || last === 'SOAPMessageV2')) {
                s = ctx.stringAt[this._skipWs(code, paren + 1)];
                push('rest_message', ni, s ? s.value : '', last, closeP);
                continue;
            }
            if (first === 'sn_ws' || this._isBuiltin(last) || first === 'this' || first === 'window') continue;
            var method = '';
            var endIdx = closeP;
            if (closeP > 0) {
                var k = this._skipWs(code, closeP + 1);
                var chain = /^\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(code.substring(k, k + 200));
                if (chain) {
                    method = chain[1];
                    var mClose = this._matchClose(code, k + chain[0].length - 1, '(', ')');
                    if (mClose > 0) endIdx = mClose;
                }
            }
            push('si_new', ni, full, method, endIdx);
        }

        // Name.method(  (uppercase, not builtin, not after `new`)
        re = /(^|[^\w$.])([A-Z][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/g;
        while ((m = re.exec(code)) !== null) {
            ni = m.index + m[1].length;
            if (this._isBuiltin(m[2])) continue;
            if (/\bnew\s*$/.test(code.substring(Math.max(0, ni - 12), ni))) continue;
            var sClose = this._matchClose(code, m.index + m[0].length - 1, '(', ')');
            push('si_static', ni, m[2], m[3], sClose);
        }

        // this.method(
        re = /(^|[^\w$.])this\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/g;
        while ((m = re.exec(code)) !== null) {
            ni = m.index + m[1].length;
            var tClose = this._matchClose(code, m.index + m[0].length - 1, '(', ')');
            push('this_call', ni, m[2], m[2], tClose);
        }

        // name(  where name is a function declared in this script (global/local)
        var locals = {};
        for (i = 0; i < ir.functions.length; i++) {
            if (ir.functions[i].owner === 'global' || ir.functions[i].owner === 'local') locals[ir.functions[i].name] = true;
        }
        re = /(^|[^\w$.])([A-Za-z_$][\w$]*)\s*\(/g;
        while ((m = re.exec(code)) !== null) {
            if (!locals.hasOwnProperty(m[2]) || this.KEYWORDS.hasOwnProperty(m[2])) continue;
            ni = m.index + m[1].length;
            if (/\b(new|function)\s*\*?\s*$/.test(code.substring(Math.max(0, ni - 14), ni))) continue;
            var lClose = this._matchClose(code, m.index + m[0].length - 1, '(', ')');
            push('local_call', ni, m[2], m[2], lClose);
            re.lastIndex = m.index + m[0].length;
        }

        // gs.include('X')
        re = /(^|[^\w$.])gs\s*\.\s*include\s*\(\s*/g;
        while ((m = re.exec(code)) !== null) {
            s = ctx.stringAt[m.index + m[0].length];
            if (s) push('include', m.index + m[1].length, s.value, '', s.end + 1);
        }

        // new GlideAjax('X') + addParam('sysparm_name', 'm')
        re = /(^|[^\w$.])(?:([A-Za-z_$][\w$]*)\s*=\s*)?new\s+GlideAjax\s*\(\s*/g;
        while ((m = re.exec(code)) !== null) {
            s = ctx.stringAt[m.index + m[0].length];
            if (!s) continue;
            var ajaxMethod = m[2] ? this._ajaxMethod(ctx, m[2], m.index) : '';
            push('glide_ajax', m.index + m[1].length, s.value, ajaxMethod, s.end + 1);
        }

        // gs.eventQueue('evt', ...)
        re = /(^|[^\w$.])gs\s*\.\s*eventQueue\s*\(\s*/g;
        while ((m = re.exec(code)) !== null) {
            s = ctx.stringAt[m.index + m[0].length];
            if (s) push('event_queue', m.index + m[1].length, s.value, '', s.end + 1);
        }

        ir.references.sort(function (a, b) {
            return a.pos - b.pos;
        });
    },

    _findPatterns: function (ctx, ir) {
        var code = ctx.code;
        var self = this;
        var re, m, ni;

        function push(kind, pos) {
            ir.patterns.push({ line: self._lineOf(ctx, pos), kind: kind, in_loop: self._inLoopPos(ir, pos), pos: pos });
        }

        re = /(^|[^\w$.])gs\s*\.\s*(log|info|print|debug|warn|error)\s*\(/g;
        while ((m = re.exec(code)) !== null) push('log_call', m.index + m[1].length);

        re = /(^|[^\w$.])gs\s*\.\s*sleep\s*\(/g;
        while ((m = re.exec(code)) !== null) push('sleep', m.index + m[1].length);

        re = /\.\s*getXMLWait\s*\(/g;
        while ((m = re.exec(code)) !== null) push('getxmlwait', m.index);

        if (ir.language === 'client') {
            re = /(^|[^\w$.])new\s+GlideRecord\s*\(/g;
            while ((m = re.exec(code)) !== null) push('client_gr', m.index + m[1].length);
        }

        // Dot-walk of >= 3 field segments on a Glide variable inside a loop (gr.a.b.c)
        var glideNames = {};
        for (var i = 0; i < ir.glide_vars.length; i++) glideNames[ir.glide_vars[i].var] = true;
        re = /(^|[^\w$.])([A-Za-z_$][\w$]*)((?:\s*\.\s*[A-Za-z_$][\w$]*){3,})/g;
        while ((m = re.exec(code)) !== null) {
            if (!glideNames.hasOwnProperty(m[2])) continue;
            ni = m.index + m[1].length;
            var segments = m[3].replace(/\s+/g, '').split('.').length - 1;
            if (code.charAt(this._skipWs(code, m.index + m[0].length)) === '(') segments--; // trailing method call
            if (segments >= 3 && this._inLoopPos(ir, ni)) push('dot_walk', ni);
        }

        ir.patterns.sort(function (a, b) {
            return a.pos - b.pos;
        });
    },

    /* ================================================================ helpers */

    /** Method name from VAR.addParam('sysparm_name', 'm') after the GlideAjax declaration. */
    _ajaxMethod: function (ctx, varName, fromIdx) {
        var code = ctx.code;
        var re = new RegExp('(^|[^\\w$.])' + this._escape(varName) + '\\s*\\.\\s*addParam\\s*\\(\\s*', 'g');
        re.lastIndex = fromIdx;
        var m;
        while ((m = re.exec(code)) !== null) {
            var s1 = ctx.stringAt[m.index + m[0].length];
            if (!s1 || s1.value !== 'sysparm_name') continue;
            var k = this._skipWs(code, s1.end + 1);
            if (code.charAt(k) !== ',') continue;
            var s2 = ctx.stringAt[this._skipWs(code, k + 1)];
            if (s2) return s2.value;
        }
        return '';
    },

    /** Index of the latest Glide variable declaration of `name` before pos, or -1. */
    _declFor: function (ir, name, pos) {
        var found = -1;
        for (var i = 0; i < ir.glide_vars.length; i++) {
            if (ir.glide_vars[i].var === name && ir.glide_vars[i].pos <= pos) found = i;
        }
        return found;
    },

    _inLoopPos: function (ir, pos) {
        for (var i = 0; i < ir.loops.length; i++) {
            if (pos > ir.loops[i].start && pos < ir.loops[i].end) return true;
        }
        return false;
    },

    _isBuiltin: function (name) {
        return this.BUILTINS.hasOwnProperty(name) || /^Glide/.test(name);
    },

    _matchClose: function (code, openIdx, open, close) {
        if (code.charAt(openIdx) !== open) return -1;
        var d = 0;
        for (var i = openIdx; i < code.length; i++) {
            var c = code.charAt(i);
            if (c === open) d++;
            else if (c === close) {
                d--;
                if (d === 0) return i;
            }
        }
        return -1;
    },

    _skipWs: function (code, idx) {
        var i = idx;
        while (i < code.length && /\s/.test(code.charAt(i))) i++;
        return i;
    },

    _prevNonWs: function (code, idx) {
        var i = idx;
        while (i >= 0 && /\s/.test(code.charAt(i))) i--;
        return i >= 0 ? code.charAt(i) : '';
    },

    _lineOf: function (ctx, idx) {
        var ls = ctx.lineStarts;
        var lo = 0;
        var hi = ls.length - 1;
        while (lo < hi) {
            var mid = (lo + hi + 1) >> 1;
            if (ls[mid] <= idx) lo = mid;
            else hi = mid - 1;
        }
        return lo + 1;
    },

    _escape: function (s) {
        return String(s).replace(/[$]/g, '\\$');
    },

    type: 'CGHPParser',
};
