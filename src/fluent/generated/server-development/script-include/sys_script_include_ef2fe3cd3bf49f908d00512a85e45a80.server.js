var CGHPSecFixtureA = Class.create();
CGHPSecFixtureA.prototype = {
  initialize: function() {},
  run: function() {
    gs.eventQueue('x_snc_code_graph_h.secfixture', null, '', '');
    var gr = new GlideRecord('x_snc_code_graph_h_app_team');
    gr.addQuery('active', true);
    gr.query();
    return gr.hasNext();
  },
  type: 'CGHPSecFixtureA'
};