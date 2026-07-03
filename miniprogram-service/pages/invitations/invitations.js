const { request, requireLogin } = require("../../utils/request");

Page({
  data: {
    invitations: [],
    creating: false
  },

  onShow() {
    if (!requireLogin()) return;
    this.loadInvitations();
  },

  onPullDownRefresh() {
    this.loadInvitations().finally(() => wx.stopPullDownRefresh());
  },

  async loadInvitations() {
    try {
      const data = await request("/api/invitations");
      this.setData({ invitations: data.invitations || [] });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },

  async createInvitation() {
    this.setData({ creating: true });
    try {
      await request("/api/invitations", { method: "POST" });
      wx.showToast({ title: "已生成", icon: "success" });
      await this.loadInvitations();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ creating: false });
    }
  },

  copyCode(event) {
    const code = event.currentTarget.dataset.code;
    wx.setClipboardData({ data: code });
  }
});
