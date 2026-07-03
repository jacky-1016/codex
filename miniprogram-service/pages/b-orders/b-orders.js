const { request, requireLogin } = require("../../utils/request");

function giftShareUrl(share) {
  const id = encodeURIComponent(String(share?.id || ""));
  if (!id) return String(share?.url || "");
  return `https://go.zyamz.com/${id}`;
}

function normalize(order) {
  return {
    ...order,
    id: String(order.id || ""),
    companyName: String(order.companyName || ""),
    asin: String(order.asin || ""),
    msku: String(order.msku || ""),
    products: Array.isArray(order.products) ? order.products : [],
    reviews: Array.isArray(order.reviews) ? order.reviews : [],
    giftCodes: Array.isArray(order.giftCodes) ? order.giftCodes : []
  };
}

Page({
  data: {
    orders: [],
    query: "",
    reviewsVisible: false,
    codesVisible: false,
    activeOrderId: "",
    activeReviews: [],
    activeCodes: []
  },

  onShow() {
    if (!requireLogin()) return;
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }
    this.loadOrders();
  },

  onPullDownRefresh() {
    this.loadOrders().finally(() => wx.stopPullDownRefresh());
  },

  async loadOrders() {
    try {
      const data = await request("/api/b-orders");
      this.setData({ orders: (data.orders || []).map(normalize) });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },

  onSearchInput(event) {
    this.setData({ query: event.detail.value });
  },

  openReviews(event) {
    const order = this.data.orders.find((item) => item.id === event.currentTarget.dataset.id);
    this.setData({
      reviewsVisible: true,
      activeOrderId: order?.id || "",
      activeReviews: Array.isArray(order?.reviews) ? order.reviews : []
    });
  },

  openCodes(event) {
    const order = this.data.orders.find((item) => item.id === event.currentTarget.dataset.id);
    this.setData({
      codesVisible: true,
      activeOrderId: order?.id || "",
      activeCodes: Array.isArray(order?.giftCodes) ? order.giftCodes : []
    });
  },

  async createGiftLink(event) {
    const order = this.data.orders.find((item) => item.id === event.currentTarget.dataset.id);
    const productIds = [
      ...(order?.products || []).map((product) => product.productId),
      order?.productId
    ].filter(Boolean);

    if (!order?.id || !productIds.length) {
      wx.showToast({ title: "该订单没有可生成链接的商品", icon: "none" });
      return;
    }

    wx.showLoading({ title: "生成中" });
    try {
      const data = await request("/api/shares", {
        method: "POST",
        data: {
          bOrderId: order.id,
          productIds
        }
      });
      const url = giftShareUrl(data.share);
      if (!url) throw new Error("链接生成失败");
      wx.setClipboardData({
        data: url,
        success() {
          wx.showToast({ title: "链接已复制", icon: "success" });
        }
      });
    } catch (error) {
      wx.showToast({ title: error.message || "生成失败", icon: "none" });
    } finally {
      wx.hideLoading();
    }
  },

  closeModal() {
    this.setData({ reviewsVisible: false, codesVisible: false, activeOrderId: "", activeReviews: [], activeCodes: [] });
  },

  noop() {},

  copyReview(event) {
    const review = this.data.activeReviews[Number(event.currentTarget.dataset.index)];
    if (!review) return;
    wx.setClipboardData({ data: `${review.title}\n${review.content}` });
  },

  copyAllReviews() {
    const text = this.data.activeReviews.map((item) => `${item.title}\n${item.content}`).join("\n\n");
    if (!text) return wx.showToast({ title: "暂无评论", icon: "none" });
    wx.setClipboardData({ data: text });
  },

  copyCode(event) {
    const code = this.data.activeCodes[Number(event.currentTarget.dataset.index)]?.code || "";
    if (!code) return;
    wx.setClipboardData({ data: code });
  },

  copyAllCodes() {
    const text = this.data.activeCodes.map((item) => item.code).filter(Boolean).join("\n");
    if (!text) return wx.showToast({ title: "暂无邀请码", icon: "none" });
    wx.setClipboardData({ data: text });
  }
});
