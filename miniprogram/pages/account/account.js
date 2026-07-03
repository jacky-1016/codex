const app = getApp();
const { request, requireLogin } = require("../../utils/request");

Page({
  data: {
    customer: {},
    balanceText: "0.00"
  },

  onShow() {
    if (!requireLogin()) return;
    this.loadAccount();
  },

  async loadAccount() {
    try {
      const [me, finance] = await Promise.all([
        request("/api/auth/customer/me"),
        request("/api/customer/finance")
      ]);
      app.globalData.customer = me.user;
      this.setData({
        customer: me.user || {},
        balanceText: Number(finance.balance || 0).toFixed(2)
      });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },

  logout() {
    app.clearToken();
    wx.reLaunch({ url: "/pages/login/login" });
  }
});
