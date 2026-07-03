Component({
  data: {
    selected: 0,
    list: [
      { pagePath: "/pages/dashboard/dashboard", text: "工作台" },
      { pagePath: "/pages/customers/customers", text: "客户" },
      { pagePath: "/pages/gift-orders/gift-orders", text: "赠品" },
      { pagePath: "/pages/b-orders/b-orders", text: "B品" },
      { pagePath: "/pages/account/account", text: "我" }
    ]
  },

  methods: {
    switchTab(event) {
      const index = Number(event.currentTarget.dataset.index);
      const item = this.data.list[index];
      if (!item) return;
      wx.switchTab({ url: item.pagePath });
    }
  }
});
