const { request, requireLogin } = require("../../utils/request");
const app = getApp();

function absoluteUrl(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/^https?:\/\//i.test(text)) return text;
  const base = String(app.globalData.apiBase || "").replace(/\/$/, "");
  return `${base}${text.startsWith("/") ? "" : "/"}${text}`;
}

function applySelectedState(product, selectedSet) {
  const selected = selectedSet.has(product.id);
  return {
    ...product,
    selected,
    buttonClass: selected ? "ghost-btn" : "primary-btn",
    buttonText: selected ? "取消选择" : "选择商品"
  };
}

function normalizeProduct(product, selectedIds) {
  const id = String(product.id || product.sku || product.msku || "");
  const image = absoluteUrl(product.image || (Array.isArray(product.images) ? product.images[0] : ""));
  const price = Number(product.price || 0);
  return applySelectedState({
    ...product,
    id,
    image,
    price,
    msku: product.msku || `MD${String(product.sku || "").slice(-5)}`,
    priceText: price.toFixed(2),
    stockStatus: product.stockStatus || "有货"
  }, new Set(selectedIds.map(String)));
}

function blankReview() {
  return {
    key: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    title: "",
    content: ""
  };
}

function imageMimeFromPath(path) {
  const ext = String(path || "").split("?")[0].split(".").pop().toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/jpeg";
}

Page({
  data: {
    products: [],
    filteredProducts: [],
    selectedIds: [],
    query: "",
    minPrice: "",
    maxPrice: "",
    orderModalVisible: false,
    asin: "",
    quantity: "1",
    imageData: "",
    imageUrl: "",
    imagePreview: "",
    reviews: [blankReview()],
    submitting: false,
    loadingProducts: false
  },

  onShow() {
    if (!requireLogin()) return;
    this.loadProducts();
  },

  onPullDownRefresh() {
    this.loadProducts().finally(() => wx.stopPullDownRefresh());
  },

  async loadProducts() {
    this.setData({ loadingProducts: true });
    try {
      const data = await request("/api/products");
      const products = (data.products || []).map((item) => normalizeProduct(item, this.data.selectedIds));
      this.setData({ products }, () => this.applyFilter());
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ loadingProducts: false });
    }
  },

  refreshProducts() {
    this.loadProducts();
  },

  applyFilter() {
    const query = this.data.query.trim().toLowerCase();
    const minPrice = this.data.minPrice === "" ? null : Number(this.data.minPrice);
    const maxPrice = this.data.maxPrice === "" ? null : Number(this.data.maxPrice);
    const selectedSet = new Set(this.data.selectedIds);
    const filteredProducts = this.data.products
      .map((item, index) => applySelectedState({ ...item, listIndex: index }, selectedSet))
      .filter((item) => {
        if (Number.isFinite(minPrice) && item.price < minPrice) return false;
        if (Number.isFinite(maxPrice) && item.price > maxPrice) return false;
        if (!query) return true;
        return [item.title, item.sku, item.msku].some((value) => String(value || "").toLowerCase().includes(query));
      });
    this.setData({ filteredProducts });
  },

  onSearchInput(event) {
    this.setData({ query: event.detail.value }, () => this.applyFilter());
  },

  onMinPriceInput(event) {
    this.setData({ minPrice: event.detail.value }, () => this.applyFilter());
  },

  onMaxPriceInput(event) {
    this.setData({ maxPrice: event.detail.value }, () => this.applyFilter());
  },

  resetFilters() {
    this.setData({ query: "", minPrice: "", maxPrice: "" }, () => this.applyFilter());
  },

  toggleProduct(event) {
    const index = Number(event.currentTarget.dataset.index);
    const source = Number.isInteger(index) ? this.data.products[index] : null;
    const id = String((source && source.id) || event.currentTarget.dataset.id || "");
    if (!id) {
      wx.showToast({ title: "商品ID缺失，无法选择", icon: "none" });
      return;
    }
    const selected = new Set(this.data.selectedIds);
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    this.setData({ selectedIds: [...selected] }, () => this.applyFilter());
  },

  openOrderModal() {
    this.setData({ orderModalVisible: true });
  },

  closeOrderModal() {
    this.setData({ orderModalVisible: false });
  },

  noop() {},

  onAsinInput(event) {
    this.setData({ asin: event.detail.value.toUpperCase() });
  },

  onQuantityInput(event) {
    this.setData({ quantity: event.detail.value });
  },

  onImageUrlInput(event) {
    const imageUrl = event.detail.value.trim();
    const next = { imageUrl };
    if (imageUrl) {
      next.imageData = "";
      next.imagePreview = imageUrl;
    } else if (!this.data.imageData) {
      next.imagePreview = "";
    }
    this.setData(next);
  },

  chooseOrderImage() {
    wx.chooseImage({
      count: 1,
      sizeType: ["compressed"],
      sourceType: ["album", "camera"],
      success: (res) => {
        const filePath = (res.tempFilePaths || [])[0];
        if (!filePath) return;
        wx.getFileSystemManager().readFile({
          filePath,
          encoding: "base64",
          success: (file) => {
            this.setData({
              imageData: `data:${imageMimeFromPath(filePath)};base64,${file.data}`,
              imageUrl: "",
              imagePreview: filePath
            });
          },
          fail: () => wx.showToast({ title: "读取图片失败", icon: "none" })
        });
      }
    });
  },

  clearOrderImage() {
    this.setData({ imageData: "", imageUrl: "", imagePreview: "" });
  },

  onReviewTitleInput(event) {
    const index = Number(event.currentTarget.dataset.index);
    const reviews = this.data.reviews.slice();
    if (!reviews[index]) return;
    reviews[index] = { ...reviews[index], title: event.detail.value };
    this.setData({ reviews });
  },

  onReviewContentInput(event) {
    const index = Number(event.currentTarget.dataset.index);
    const reviews = this.data.reviews.slice();
    if (!reviews[index]) return;
    reviews[index] = { ...reviews[index], content: event.detail.value };
    this.setData({ reviews });
  },

  addReview() {
    this.setData({ reviews: [...this.data.reviews, blankReview()] });
  },

  removeReview(event) {
    const index = Number(event.currentTarget.dataset.index);
    const reviews = this.data.reviews.filter((_, itemIndex) => itemIndex !== index);
    this.setData({ reviews: reviews.length ? reviews : [blankReview()] });
  },

  async submitOrder() {
    const asin = this.data.asin.trim().toUpperCase();
    const quantity = Number(this.data.quantity);
    const reviews = this.data.reviews.map((review) => ({
      title: String(review.title || "").trim(),
      content: String(review.content || "").trim()
    }));
    if (!this.data.selectedIds.length) return wx.showToast({ title: "请选择商品", icon: "none" });
    if (!/^[A-Z0-9]{5,20}$/.test(asin)) return wx.showToast({ title: "请输入正确 ASIN", icon: "none" });
    if (!Number.isInteger(quantity) || quantity < 1) return wx.showToast({ title: "请输入正确数量", icon: "none" });
    if (reviews.some((review) => !review.title || !review.content)) {
      return wx.showToast({ title: "请填写每条评论标题和内容", icon: "none" });
    }
    this.setData({ submitting: true });
    try {
      await request("/api/b-orders", {
        method: "POST",
        data: {
          productIds: this.data.selectedIds,
          asin,
          quantity,
          reviews,
          imageData: this.data.imageData,
          imageUrl: this.data.imageData ? "" : this.data.imageUrl.trim()
        }
      });
      wx.showToast({ title: "下单成功", icon: "success" });
      this.setData({
        selectedIds: [],
        orderModalVisible: false,
        asin: "",
        quantity: "1",
        imageData: "",
        imageUrl: "",
        imagePreview: "",
        reviews: [blankReview()]
      }, () => this.applyFilter());
    } catch (error) {
      wx.showToast({ title: error.message, icon: "none" });
    } finally {
      this.setData({ submitting: false });
    }
  }
});
