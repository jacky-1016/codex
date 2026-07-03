const { request, requireLogin } = require("../../utils/request");

function normalizeOrder(row) {
  const completed = row.status === "completed" && row.amazonOrderNumber && row.trackingNumber;
  const recordId = row.recordId || row.giftOrderRecordId || "";
  return {
    ...row,
    recordId,
    rowId: row.rowId || `${row.orderId}-${row.unitNumber || ""}-${row.msku || ""}-${recordId}`,
    msku: row.msku || "-",
    asin: row.asin || "-",
    priceText: row.hasGiftData ? Number(row.price || 0).toFixed(2) : "-",
    amazonOrderNumber: row.amazonOrderNumber || "-",
    trackingNumber: row.trackingNumber || "-",
    channel: row.channel || "-",
    recipient: row.recipient || "-",
    phone: row.phone || "-",
    shippingAddress: row.shippingAddress || "-",
    recipientValue: row.recipient || "",
    phoneValue: row.phone || "",
    shippingAddressValue: row.shippingAddress || "",
    canEditAddress: Boolean(recordId),
    completed,
    statusText: completed ? "已完成" : "未完成"
  };
}

Page({
  data: {
    orders: [],
    filteredOrders: [],
    query: "",
    loading: false,
    editModalVisible: false,
    editingRecordId: "",
    editRecipient: "",
    editPhone: "",
    editShippingAddress: "",
    savingAddress: false
  },

  onShow() {
    if (!requireLogin()) return;
    this.loadOrders();
  },

  onPullDownRefresh() {
    this.loadOrders().finally(() => wx.stopPullDownRefresh());
  },

  async loadOrders() {
    this.setData({ loading: true });
    try {
      const data = await request("/api/customer/orders");
      const orders = (data.orders || []).map(normalizeOrder);
      this.setData({ orders }, () => this.applyFilter());
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ loading: false });
    }
  },

  refreshOrders() {
    this.loadOrders();
  },

  onSearchInput(event) {
    this.setData({ query: event.detail.value }, () => this.applyFilter());
  },

  applyFilter() {
    const query = this.data.query.trim().toLowerCase();
    const filteredOrders = this.data.orders.filter((item) => {
      if (!query) return true;
      return [item.orderId, item.asin, item.amazonOrderNumber, item.trackingNumber, item.msku]
        .some((value) => String(value || "").toLowerCase().includes(query));
    });
    this.setData({ filteredOrders });
  },

  openAddressModal(event) {
    const recordId = String(event.currentTarget.dataset.recordId || "");
    if (!recordId) {
      wx.showToast({ title: "赠品领取后可修改地址", icon: "none" });
      return;
    }
    const order = this.data.orders.find((item) => item.recordId === recordId);
    if (!order) return;
    this.setData({
      editModalVisible: true,
      editingRecordId: recordId,
      editRecipient: order.recipientValue,
      editPhone: order.phoneValue,
      editShippingAddress: order.shippingAddressValue
    });
  },

  closeAddressModal() {
    if (this.data.savingAddress) return;
    this.setData({
      editModalVisible: false,
      editingRecordId: "",
      editRecipient: "",
      editPhone: "",
      editShippingAddress: ""
    });
  },

  noop() {},

  onRecipientInput(event) {
    this.setData({ editRecipient: event.detail.value });
  },

  onPhoneInput(event) {
    this.setData({ editPhone: event.detail.value });
  },

  onAddressInput(event) {
    this.setData({ editShippingAddress: event.detail.value });
  },

  async saveAddress() {
    const recordId = this.data.editingRecordId;
    const recipient = this.data.editRecipient.trim();
    const phone = this.data.editPhone.trim();
    const shippingAddress = this.data.editShippingAddress.trim();
    if (!recordId) return;
    if (!recipient) return wx.showToast({ title: "请输入收货人", icon: "none" });
    if (!phone) return wx.showToast({ title: "请输入联系电话", icon: "none" });
    if (!shippingAddress) return wx.showToast({ title: "请输入收货地址", icon: "none" });
    this.setData({ savingAddress: true });
    try {
      await request(`/api/customer/orders/${encodeURIComponent(recordId)}`, {
        method: "POST",
        data: { recipient, phone, shippingAddress }
      });
      wx.showToast({ title: "已保存", icon: "success" });
      this.setData({ editModalVisible: false });
      await this.loadOrders();
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ savingAddress: false });
    }
  }
});
