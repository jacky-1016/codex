const { request, requireLogin } = require("../../utils/request");

function financeTypeLabel(type) {
  if (type === "recharge") return "充值";
  if (type === "gift-debit") return "赠品扣款";
  return type || "-";
}

function normalizeTransaction(item) {
  const amount = Number(item.amount || 0);
  return {
    ...item,
    typeText: financeTypeLabel(item.type),
    amountText: amount.toFixed(2),
    amountClass: amount < 0 ? "tx-amount-negative" : "tx-amount-positive",
    beforeBalance: Number(item.beforeBalance || 0).toFixed(2),
    afterBalance: Number(item.afterBalance || 0).toFixed(2),
    relatedOrderText: item.relatedOrderText || item.bOrderId || item.giftOrderRecordId || "-",
    remark: item.remark || "-",
    createdAtText: item.createdAt ? new Date(item.createdAt).toLocaleString() : "-"
  };
}

Page({
  data: {
    balanceText: "0.00",
    transactions: []
  },

  onShow() {
    if (!requireLogin()) return;
    this.loadFinance();
  },

  onPullDownRefresh() {
    this.loadFinance().finally(() => wx.stopPullDownRefresh());
  },

  async loadFinance() {
    try {
      const data = await request("/api/customer/finance");
      this.setData({
        balanceText: Number(data.balance || 0).toFixed(2),
        transactions: (data.transactions || []).map(normalizeTransaction)
      });
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    }
  }
});
