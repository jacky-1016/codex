const { request, requireLogin } = require("../../utils/request");

function money(value) {
  return Number(value || 0).toFixed(2);
}

function reminderText(customer) {
  return `${customer.companyName || customer.username}，您好，当前账户余额为 ${money(customer.balance)}，余额偏低。为避免赠品订单处理受影响，请及时安排充值，谢谢。`;
}

Page({
  data: {
    user: {},
    stats: {
      customers: 0,
      lowBalance: 0,
      giftPending: 0,
      bOrders: 0
    },
    customers: []
  },

  onShow() {
    if (!requireLogin()) return;
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    this.loadDashboard();
  },

  onPullDownRefresh() {
    this.loadDashboard().finally(() => wx.stopPullDownRefresh());
  },

  async loadDashboard() {
    try {
      const [me, finance, giftOrders, bOrders] = await Promise.all([
        request("/api/auth/admin/me"),
        request("/api/dashboard-finance"),
        request("/api/orders"),
        request("/api/b-orders")
      ]);
      const customers = (finance.customers || []).map((customer) => ({
        ...customer,
        balanceText: money(customer.balance),
        reminderText: reminderText(customer)
      }));
      this.setData({
        user: me.user || {},
        customers,
        stats: {
          customers: customers.length,
          lowBalance: customers.filter((item) => Number(item.balance || 0) <= 20).length,
          giftPending: (giftOrders.orders || []).filter((order) => order.status !== "completed").length,
          bOrders: (bOrders.orders || []).length
        }
      });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },

  copyReminder(event) {
    const customer = this.data.customers.find((item) => item.id === event.currentTarget.dataset.id);
    if (!customer) return;
    wx.setClipboardData({ data: customer.reminderText });
  }
});
