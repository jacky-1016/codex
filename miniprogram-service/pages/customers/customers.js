const { request, requireLogin } = require("../../utils/request");

function money(value) {
  return Number(value || 0).toFixed(2);
}

function reminderText(customer) {
  return `${customer.companyName || customer.username}，您好，当前账户余额为 ${money(customer.balance)}，余额偏低。为避免赠品订单处理受影响，请及时安排充值，谢谢。`;
}

Page({
  data: {
    customers: [],
    query: ""
  },

  onShow() {
    if (!requireLogin()) return;
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    this.loadCustomers();
  },

  onPullDownRefresh() {
    this.loadCustomers().finally(() => wx.stopPullDownRefresh());
  },

  async loadCustomers() {
    try {
      const data = await request("/api/dashboard-finance");
      this.setData({
        customers: (data.customers || []).map((item) => ({
          ...item,
          balanceText: money(item.balance),
          reminderText: reminderText(item)
        }))
      });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },

  onSearchInput(event) {
    this.setData({ query: event.detail.value });
  },

  copyReminder(event) {
    const customer = this.data.customers.find((item) => item.id === event.currentTarget.dataset.id);
    if (!customer) return;
    wx.setClipboardData({ data: customer.reminderText });
  }
});
