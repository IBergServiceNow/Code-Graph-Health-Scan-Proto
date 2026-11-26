import '@servicenow/sdk/global'
import { Test } from '@servicenow/sdk/core'

// Pure parser unit test: no DB fixtures, the parser and rulebook run on string literals only.
Test(
    {
        $id: Now.ID['cghp_parser_unit_test'],
        name: 'CGHP Proto 1 - Parser unit test',
        description:
            'Runs CGHPParser on literal sources (no DB) and asserts the T9/O7 fixes: a regex literal after return does not corrupt string/brace scanning (chk and other on one line are both found, the query on x_snc_code_graph_h_rule is seen); calls inside template ${} interpolations are references while template text is not; arrow functions are functions with the db_op inside their line range; Object.extendsObject methods are listed and parent_class is BaseUtil; comments yield no references; CGHPRulebook.functionExists agrees with listFunctions (kid true, all false).',
        failOnServerError: false,
    },
    (atf) => {
        atf.server.runServerSideScript({
            $id: Now.ID['cghp_parser_unit_run'],
            script: `
(function(outputs, steps, params, stepResult, assertEqual) {
    var NL = '\\n';
    var TBL = 'x_snc_code_graph_h_rule';
    var p = new x_snc_code_graph_h.CGHPParser();
    var got = {};

    function names(list) {
        var o = [];
        for (var i = 0; i < list.length; i++) o.push(list[i].name);
        return o;
    }
    function fnByName(list, n) {
        for (var i = 0; i < list.length; i++) if (list[i].name === n) return list[i];
        return null;
    }
    function hasQuery(ir, table) {
        for (var i = 0; i < ir.db_ops.length; i++) {
            if (ir.db_ops[i].op === 'query' && ir.db_ops[i].table === table) return ir.db_ops[i];
        }
        return null;
    }
    function hasRef(ir, kind, target) {
        for (var i = 0; i < ir.references.length; i++) {
            if (ir.references[i].kind === kind && ir.references[i].target_name === target) return true;
        }
        return false;
    }

    // a) regex literal after return (contains a quote) followed by another method on the same line
    var srcA = [
        'var RegexHolder = Class.create();',
        'RegexHolder.prototype = {',
        '  initialize: function() {},',
        '  chk: function(x) { return /\\'/.test(x); }, other: function() { var g = new GlideRecord(\\'x_snc_code_graph_h_rule\\'); g.query(); },',
        '  type: \\'RegexHolder\\'',
        '};'
    ].join(NL);
    var fa = p.listFunctions(srcA);
    var na = names(fa);
    var chkA = fnByName(fa, 'chk');
    got.a_functions = na.join(',');
    got.a_chk = na.indexOf('chk') !== -1;
    got.a_other = na.indexOf('other') !== -1;
    got.a_chk_one_line = !!chkA && chkA.line_start === 4 && chkA.line_end === 4;
    got.a_query = !!hasQuery(p.parse(srcA), TBL);

    // b) template literal: calls inside the interpolation are code, template text is data
    var BT = String.fromCharCode(96);
    var DL = '$' + '{';
    var srcB = [
        'var Tpl = Class.create();',
        'Tpl.prototype = {',
        '  run: function(u) {',
        '    var s = ' + BT + 'Hello ' + DL + 'new CGHPTplTarget().go()' + '} and new CGHPTplText().no() ' + DL + 'u.name' + '}' + BT + ';',
        '    return s;',
        '  },',
        '  type: \\'Tpl\\'',
        '};'
    ].join(NL);
    var irB = p.parse(srcB);
    got.b_target = hasRef(irB, 'si_new', 'CGHPTplTarget');
    got.b_text_ignored = !hasRef(irB, 'si_new', 'CGHPTplText');
    got.b_run = names(p.listFunctions(srcB)).indexOf('run') !== -1;

    // c) arrow function with a block body
    var srcC = [
        'var helper = (a) => {',
        '  var q = new GlideRecord(\\'x_snc_code_graph_h_rule\\');',
        '  q.query();',
        '  return a;',
        '};',
        'var after = 1;'
    ].join(NL);
    var fc = p.listFunctions(srcC);
    var helper = fnByName(fc, 'helper');
    var qC = hasQuery(p.parse(srcC), TBL);
    got.c_helper = !!helper;
    got.c_helper_range = helper ? helper.line_start + '-' + helper.line_end : '';
    got.c_query_line = qC ? qC.line : 0;
    got.c_query_inside = !!helper && !!qC && qC.line >= helper.line_start && qC.line <= helper.line_end;

    // d) Object.extendsObject
    var srcD = [
        'var Child = Class.create();',
        'Child.prototype = Object.extendsObject(BaseUtil, {',
        '  initialize: function() {},',
        '  kid: function() { return 1; },',
        '  type: \\'Child\\'',
        '});'
    ].join(NL);
    var fd = p.listFunctions(srcD);
    var nd = names(fd);
    var kid = fnByName(fd, 'kid');
    got.d_kid = nd.indexOf('kid') !== -1;
    got.d_kid_owner = kid ? kid.owner : '';
    got.d_initialize = nd.indexOf('initialize') !== -1;
    got.d_parent = p.parse(srcD).parent_class;

    // e) comments are data (R10)
    var srcE = [
        '// new CGHPCommentOnly().x()',
        '/* new CGHPCommentTwo().y() */',
        'var z = 1;'
    ].join(NL);
    got.e_refs = p.parse(srcE).references.length;

    // f) O7: the rulebook uses the same function lister
    var rb = new x_snc_code_graph_h.CGHPRulebook();
    got.f_kid = rb.functionExists(srcD, 'kid');
    got.f_all = rb.functionExists(srcD, 'all');

    stepResult.setOutputMessage(JSON.stringify(got));

    assertEqual({ name: 'a) chk found after regex literal', shouldbe: true, value: got.a_chk });
    assertEqual({ name: 'a) other found on the same line', shouldbe: true, value: got.a_other });
    assertEqual({ name: 'a) chk body ends on its line', shouldbe: true, value: got.a_chk_one_line });
    assertEqual({ name: 'a) query on rule table seen', shouldbe: true, value: got.a_query });
    assertEqual({ name: 'b) si_new CGHPTplTarget in interpolation', shouldbe: true, value: got.b_target });
    assertEqual({ name: 'b) template text is not a reference', shouldbe: true, value: got.b_text_ignored });
    assertEqual({ name: 'b) run still found', shouldbe: true, value: got.b_run });
    assertEqual({ name: 'c) arrow helper found', shouldbe: true, value: got.c_helper });
    assertEqual({ name: 'c) db_op inside helper range', shouldbe: true, value: got.c_query_inside });
    assertEqual({ name: 'd) kid found', shouldbe: true, value: got.d_kid });
    assertEqual({ name: 'd) kid is a class method', shouldbe: 'class', value: got.d_kid_owner });
    assertEqual({ name: 'd) initialize listed', shouldbe: true, value: got.d_initialize });
    assertEqual({ name: 'd) parent_class', shouldbe: 'BaseUtil', value: got.d_parent });
    assertEqual({ name: 'e) comments give no references', shouldbe: 0, value: got.e_refs });
    assertEqual({ name: 'f) functionExists kid', shouldbe: true, value: got.f_kid });
    assertEqual({ name: 'f) functionExists all', shouldbe: false, value: got.f_all });
    return true;
})(outputs, steps, params, stepResult, assertEqual);
`,
        })
    }
)
