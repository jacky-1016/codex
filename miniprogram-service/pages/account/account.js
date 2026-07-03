const app = getApp();
const { request, requireLogin } = require("../../utils/request");

Page({
  data: {
    user: {},
    invitations: [],
    creating: false
  },

  onShow() {
    if (!requireLogin()) return;
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 4 });
    }
    this.loadAccount();
  },

  async loadAccount() {
    try {
      const [me, invitations] = await Promise.all([
        request("/api/auth/admin/me"),
        request("/api/invitations")
      ]);
      app.globalData.user = me.user;
      this.setData({
        user: me.user || {},
        invitations: invitations.invitations || []
      });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },

  async createInvitation() {
    this.setData({ creating: true });
    try {
      await request("/api/invitations", { method: "POST" });
      wx.showToast({ title: "已生成", icon: "success" });
      await this.loadAccount();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ creating: false });
    }
  },

  copyCode(event) {
    wx.setClipboardData({ data: event.currentTarget.dataset.code });
  },

  logout() {
    app.clearToken();
    wx.reLaunch({ url: "/pages/login/login" });
  }
});
