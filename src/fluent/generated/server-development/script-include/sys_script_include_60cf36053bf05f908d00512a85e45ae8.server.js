var CGHPFixtureB = Class.create();
CGHPFixtureB.prototype = {
  initialize: function() {},
  ping: function() { return 1; },
  secret: function() { var q = new GlideRecord('x_snc_code_graph_h_rule'); q.query(); },
  type: 'CGHPFixtureB'
};