const app = getApp();
const { request } = require("../../utils/request");

Page({
  data: {
    username: "",
    password: "",
    loading: false
  },

  onUsernameInput(event) {
    this.setData({ username: event.detail.value });
  },

  onPasswordInput(event) {
    this.setData({ password: event.detail.value });
  },

  async login() {
    const username = this.data.username.trim();
    const password = this.data.password;
    if (!username || !password) {
      wx.showToast({ title: "请输入账号密码", icon: "none" });
      return;
    }
    this.setData({ loading: true });
    try {
      const data = await request("/api/auth/customer/login", {
        method: "POST",
        data: { username, password }
      });
      app.setToken(data.token);
      app.globalData.customer = data.user;
      wx.switchTab({ url: "/pages/products/products" });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ loading: false });
    }
  }
});
