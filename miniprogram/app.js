App({
  globalData: {
    apiBase: "https://www.zyamz.com",
    tokenKey: "woxuanku_customer_token",
    customer: null
  },

  token() {
    return wx.getStorageSync(this.globalData.tokenKey) || "";
  },

  setToken(token) {
    wx.setStorageSync(this.globalData.tokenKey, token || "");
  },

  clearToken() {
    wx.removeStorageSync(this.globalData.tokenKey);
    this.globalData.customer = null;
  }
});
