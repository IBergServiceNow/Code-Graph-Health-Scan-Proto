var CGHPGraphFixture = Class.create();
CGHPGraphFixture.prototype = {
  initialize: function() {},
  top: function() {
    this.loopy();
    this.calm();
  },
  loopy: function() {
    var g = new GlideRecord('x_snc_code_graph_h_app_team');
    g.addQuery('active', true);
    g.setLimit(10);
    g.query();
    while (g.next()) {
      var r = new GlideRecord('x_snc_code_graph_h_rule');
      r.get(g.getValue('team'));
    }
  },
  calm: function() {
    return 1;
  },
  type: 'CGHPGraphFixture'
};