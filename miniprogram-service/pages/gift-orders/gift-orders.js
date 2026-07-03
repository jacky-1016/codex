const { request, requireLogin } = require("../../utils/request");

function normalize(order) {
  return {
    ...order,
    id: String(order.id || ""),
    rowId: order.recordId || order.id,
    companyName: String(order.companyName || ""),
    msku: String(order.msku || ""),
    sku: String(order.sku || ""),
    recipient: String(order.recipient || ""),
    phone: String(order.phone || ""),
    shippingAddress: String(order.shippingAddress || ""),
    trackingNumber: String(order.trackingNumber || ""),
    channel: String(order.channel || ""),
    amazonOrderNumber: String(order.amazonOrderNumber || ""),
    statusText: order.status === "completed" ? "已处理" : "待处理",
    priceText: Number(order.price || 0).toFixed(2)
  };
}

Page({
  data: {
    orders: [],
    query: "",
    editVisible: false,
    editId: "",
    amazonOrderNumber: "",
    trackingNumber: "",
    channel: "",
    recipient: "",
    phone: "",
    shippingAddress: "",
    saving: false
  },

  onShow() {
    if (!requireLogin()) return;
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    this.loadOrders();
  },

  onPullDownRefresh() {
    this.loadOrders().finally(() => wx.stopPullDownRefresh());
  },

  async loadOrders() {
    try {
      const data = await request("/api/orders");
      this.setData({ orders: (data.orders || []).map(normalize) });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  },

  onSearchInput(event) {
    this.setData({ query: event.detail.value });
  },

  openEdit(event) {
    const id = event.currentTarget.dataset.id;
    const order = this.data.orders.find((item) => item.rowId === id);
    if (!order) return;
    this.setData({
      editVisible: true,
      editId: order.rowId,
      amazonOrderNumber: order.amazonOrderNumber || "",
      trackingNumber: order.trackingNumber || "",
      channel: order.channel || "",
      recipient: order.recipient || "",
      phone: order.phone || "",
      shippingAddress: order.shippingAddress || ""
    });
  },

  closeEdit() {
    if (this.data.saving) return;
    this.setData({
      editVisible: false,
      editId: "",
      amazonOrderNumber: "",
      trackingNumber: "",
      channel: "",
      recipient: "",
      phone: "",
      shippingAddress: ""
    });
  },

  noop() {},

  onAmazonInput(event) {
    this.setData({ amazonOrderNumber: event.detail.value });
  },

  onTrackingInput(event) {
    this.setData({ trackingNumber: event.detail.value });
  },

  onChannelInput(event) {
    this.setData({ channel: event.detail.value });
  },

  async saveOrder() {
    const id = this.data.editId;
    if (!id) return;
    this.setData({ saving: true });
    try {
      await request(`/api/orders/${encodeURIComponent(id)}`, {
        method: "POST",
        data: {
          amazonOrderNumber: this.data.amazonOrderNumber.trim(),
          trackingNumber: this.data.trackingNumber.trim(),
          channel: this.data.channel.trim()
        }
      });
      wx.showToast({ title: "已保存", icon: "success" });
      this.setData({ editVisible: false });
      await this.loadOrders();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ saving: false });
    }
  },

  async markCompleted(event) {
    const id = event.currentTarget.dataset.id;
    try {
      await request(`/api/orders/${encodeURIComponent(id)}`, {
        method: "POST",
        data: { status: "completed" }
      });
      wx.showToast({ title: "已处理", icon: "success" });
      await this.loadOrders();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  }
});
