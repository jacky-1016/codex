const app = getApp();

function request(path, options = {}) {
  const token = app.token();
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${app.globalData.apiBase}${path}`,
      method: options.method || "GET",
      data: options.data || {},
      header: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      success(response) {
        const data = response.data || {};
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(data.error || "请求失败"));
          return;
        }
        resolve(data);
      },
      fail(error) {
        reject(new Error(error.errMsg || "网络请求失败"));
      }
    });
  });
}

function requireLogin() {
  if (!app.token()) {
    wx.reLaunch({ url: "/pages/login/login" });
    return false;
  }
  return true;
}

module.exports = {
  request,
  requireLogin
};
