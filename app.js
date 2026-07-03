const STORAGE_KEY = "woxuanku-products-v1";
const ADMIN_TOKEN_KEY = "woxuanku-admin-token";
const DISMISSED_BATCH_KEY = "woxuanku-dismissed-completed-batch";
const ADMIN_ACTIVE_MODULE_KEY = "woxuanku-admin-active-module";

let products = loadProducts();
let giftOrders = [];
let bOrders = [];
const selectedGiftOrderIds = new Set();
let currentStaff = null;
let activeQuery = "";
let productMinPrice = null;
let productMaxPrice = null;
let toastTimer;
let batchPollTimer;
let batchEditing = false;
let currentBatch = null;
let editingImages = [];
const selectedProductIds = new Set();
let giftOrderQuery = "";
let bOrderQuery = "";
let activeBOrderReviews = [];
let activeBOrderReviewsOrderId = "";
let activeBOrderGiftCodes = [];
let activeBOrderGiftCodeOrderId = "";
let dashboardFinance = { customers: [], transactions: [] };
let dashboardInvitations = [];
let financeCustomers = [];
let financeTransactions = [];
let auditLogs = [];
let financeRechargeProofData = "";
let financeRechargeProofName = "";
let financeTransactionFilters = {
  customerId: "",
  type: "",
  start: "",
  end: "",
  keyword: ""
};
let activeGiftImageBlob = null;
let activeGiftImageUrl = "";
const MAX_GIFT_IMAGE_PRODUCTS = 10;

const GIFT_ORDER_EXPORT_FIELDS = [
  { key: "id", label: "订单编号", value: (order) => order.id },
  { key: "orderImage", label: "B品主图", value: (order) => order.orderImage || "" },
  { key: "title", label: "商品名称", value: (order) => order.title },
  { key: "asin", label: "ASIN", value: (order) => order.asin },
  { key: "sku", label: "SKU", value: (order) => order.sku },
  { key: "msku", label: "MSKU", value: (order) => order.msku },
  { key: "price", label: "价格", value: (order) => Number(order.price || 0).toFixed(2) },
  { key: "companyName", label: "公司名", value: (order) => order.companyName },
  { key: "giftCode", label: "MSKU", value: (order) => order.msku || order.giftCode || "" },
  { key: "amazonOrderNumber", label: "亚马逊订单号", value: (order) => order.amazonOrderNumber },
  { key: "trackingNumber", label: "物流单号", value: (order) => order.trackingNumber },
  { key: "channel", label: "渠道", value: (order) => order.channel },
  { key: "recipient", label: "收货人", value: (order) => order.recipient },
  { key: "shippingAddress", label: "收货地址", value: (order) => order.shippingAddress },
  { key: "phone", label: "联系电话", value: (order) => order.phone },
  { key: "createdAt", label: "领取时间", value: (order) => order.createdAt ? new Date(order.createdAt).toLocaleString("zh-CN") : "" },
  { key: "status", label: "状态", value: (order) => orderStatusLabel(order.status) }
];

const B_ORDER_EXPORT_FIELDS = [
  { key: "id", label: "订单号", value: (order) => order.id },
  { key: "asin", label: "ASIN", value: (order) => order.asin },
  { key: "companyName", label: "公司名", value: (order) => order.companyName },
  { key: "image", label: "主图", value: (order) => order.image },
  { key: "msku", label: "MSKU", value: (order) => bOrderMskus(order) },
  { key: "quantity", label: "数量", value: (order) => Number(order.quantity || 0) },
  { key: "reviews", label: "评论内容", value: (order) => formatBOrderReviews(order.reviews || []) },
  { key: "customerUsername", label: "客户账号", value: (order) => order.customerUsername },
  { key: "createdAt", label: "创建时间", value: (order) => order.createdAt ? new Date(order.createdAt).toLocaleString("zh-CN") : "" }
];

const FINANCE_CUSTOMER_EXPORT_FIELDS = [
  { key: "companyName", label: "公司名", value: (customer) => customer.companyName },
  { key: "username", label: "客户账号", value: (customer) => customer.username },
  { key: "balance", label: "余额", value: (customer) => Number(customer.balance || 0).toFixed(2) },
  { key: "totalRecharge", label: "累计充值", value: (customer) => Number(customer.totalRecharge || 0).toFixed(2) },
  { key: "totalDebit", label: "累计扣款", value: (customer) => Number(customer.totalDebit || 0).toFixed(2) },
  { key: "updatedAt", label: "更新时间", value: (customer) => customer.updatedAt ? new Date(customer.updatedAt).toLocaleString("zh-CN") : "" }
];

const FINANCE_TRANSACTION_EXPORT_FIELDS = [
  { key: "createdAt", label: "时间", value: (transaction) => transaction.createdAt ? new Date(transaction.createdAt).toLocaleString("zh-CN") : "" },
  { key: "type", label: "类型", value: (transaction) => financeTypeLabel(transaction.type) },
  { key: "companyName", label: "公司名", value: (transaction) => transaction.companyName || "-" },
  { key: "customerUsername", label: "客户账号", value: (transaction) => transaction.customerUsername || "-" },
  { key: "amount", label: "金额", value: (transaction) => Number(transaction.amount || 0).toFixed(2) },
  { key: "beforeBalance", label: "操作前", value: (transaction) => Number(transaction.beforeBalance || 0).toFixed(2) },
  { key: "afterBalance", label: "操作后", value: (transaction) => Number(transaction.afterBalance || 0).toFixed(2) },
  { key: "relatedOrder", label: "关联订单", value: (transaction) => financeRelatedOrderText(transaction) },
  { key: "bOrderId", label: "B品订单号", value: (transaction) => transaction.bOrderId || "-" },
  { key: "asin", label: "ASIN", value: (transaction) => transaction.asin || "-" },
  { key: "msku", label: "MSKU", value: (transaction) => transaction.msku || "-" },
  { key: "giftOrderRecordId", label: "赠品记录", value: (transaction) => transaction.giftOrderRecordId || "-" },
  { key: "proofImage", label: "充值凭证", value: (transaction) => transaction.proofImage || "-" },
  { key: "proofFileName", label: "凭证文件名", value: (transaction) => transaction.proofFileName || "-" },
  { key: "operatorName", label: "操作人", value: (transaction) => transaction.operatorName || "-" },
  { key: "remark", label: "备注", value: (transaction) => transaction.remark || "-" }
];

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => document.querySelectorAll(selector);

const customSelects = new WeakMap();

function selectOptionLabel(select) {
  const selected = select.options[select.selectedIndex];
  return selected ? selected.textContent.trim() : "请选择";
}

function closeCustomSelects(except = null) {
  document.querySelectorAll(".custom-select.open").forEach((wrapper) => {
    if (wrapper !== except) wrapper.classList.remove("open");
  });
}

function renderCustomSelect(select, query = "") {
  const state = customSelects.get(select);
  if (!state) return;
  const options = [...select.options].map((option) => ({
    value: option.value,
    label: option.textContent.trim(),
    disabled: option.disabled
  }));
  const normalizedQuery = query.trim().toLowerCase();
  const visibleOptions = normalizedQuery
    ? options.filter((option) => option.label.toLowerCase().includes(normalizedQuery) || option.value.toLowerCase().includes(normalizedQuery))
    : options;

  state.label.textContent = selectOptionLabel(select);
  state.searchWrap.hidden = options.length <= 10;
  state.list.innerHTML = visibleOptions.map((option) => `
    <button
      class="custom-select-option ${option.value === select.value ? "selected" : ""}"
      type="button"
      data-value="${escapeHtml(option.value)}"
      ${option.disabled ? "disabled" : ""}
    >
      <span>${option.value === select.value ? "✓" : ""}</span>
      <strong>${escapeHtml(option.label)}</strong>
    </button>
  `).join("") || "<p class=\"custom-select-empty\">没有匹配内容</p>";
}

function enhanceSelect(select) {
  if (customSelects.has(select)) {
    renderCustomSelect(select);
    return;
  }

  const wrapper = document.createElement("div");
  wrapper.className = "custom-select";
  wrapper.innerHTML = `
    <button class="custom-select-trigger" type="button">
      <span class="custom-select-label"></span>
      <span class="custom-select-arrow">⌄</span>
    </button>
    <div class="custom-select-panel">
      <div class="custom-select-search-wrap">
        <input class="custom-select-search" type="search" placeholder="搜索选项" autocomplete="off" />
      </div>
      <div class="custom-select-list"></div>
    </div>
  `;
  select.classList.add("custom-select-native");
  select.after(wrapper);

  const state = {
    wrapper,
    trigger: wrapper.querySelector(".custom-select-trigger"),
    label: wrapper.querySelector(".custom-select-label"),
    searchWrap: wrapper.querySelector(".custom-select-search-wrap"),
    search: wrapper.querySelector(".custom-select-search"),
    list: wrapper.querySelector(".custom-select-list")
  };
  customSelects.set(select, state);

  state.trigger.addEventListener("click", () => {
    const willOpen = !wrapper.classList.contains("open");
    closeCustomSelects(wrapper);
    wrapper.classList.toggle("open", willOpen);
    if (willOpen) {
      state.search.value = "";
      renderCustomSelect(select);
      if (!state.searchWrap.hidden) state.search.focus();
    }
  });

  state.search.addEventListener("input", () => renderCustomSelect(select, state.search.value));

  state.list.addEventListener("click", (event) => {
    const option = event.target.closest(".custom-select-option");
    if (!option || option.disabled) return;
    select.value = option.dataset.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    closeCustomSelects();
    renderCustomSelect(select);
  });

  select.addEventListener("change", () => renderCustomSelect(select));
  renderCustomSelect(select);
}

function refreshCustomSelects(root = document) {
  root.querySelectorAll("select").forEach(enhanceSelect);
}

document.addEventListener("click", (event) => {
  if (!event.target.closest(".custom-select")) closeCustomSelects();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeCustomSelects();
});

document.addEventListener("error", (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement)) return;
  const thumbnail = image.closest(".detail-thumbnail");
  if (thumbnail) {
    thumbnail.remove();
    return;
  }
  if (image.closest("#imagePreview")) {
    image.parentElement.innerHTML = "<span>图片无法加载，请检查地址</span>";
    return;
  }
  image.hidden = true;
}, true);

if (location.protocol === "file:") {
  location.replace("http://127.0.0.1:8000/");
}

function loadProducts() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
}

function saveProducts() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
  render();
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function money(value) {
  const number = Number(value);
  return Number.isFinite(number)
    ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(number)
    : "$0.00";
}

function sortedProducts(list) {
  return [...list].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function adminEntryMode() {
  const hostname = location.hostname.toLowerCase();
  const pathname = location.pathname.replace(/\/+$/, "") || "/";
  if (hostname === "fandan.zyamz.com" || pathname === "/dispatcher") return "dispatcher";
  return "staff";
}

function entryRoleError(user) {
  const mode = adminEntryMode();
  if (mode === "dispatcher" && !user?.isDispatcher) {
    return "这个入口只允许放单员登录";
  }
  if (mode !== "dispatcher" && user?.isDispatcher) {
    return "放单员请使用放单员入口登录";
  }
  return "";
}

function applyAdminEntryText() {
  const dispatcherEntry = adminEntryMode() === "dispatcher";
  $("#adminLoginEyebrow").textContent = dispatcherEntry ? "DISPATCHER PORTAL" : "WOXUANKU ADMIN";
  $("#adminLoginTitle").textContent = dispatcherEntry ? "放单员登录" : "沃选库用户登录";
  $("#adminLoginHint").textContent = dispatcherEntry
    ? "此入口只允许放单员账号登录。"
    : "请使用管理员分配的后台账号登录。";
}

function savedAdminModule() {
  const moduleName = localStorage.getItem(ADMIN_ACTIVE_MODULE_KEY) || "dashboard";
  if (currentStaff?.isFinance && !["dashboard", "orders", "bOrders", "finance", "auditLogs", "selfAccount"].includes(moduleName)) {
    return "finance";
  }
  if (currentStaff?.isService && !["dashboard", "orders", "bOrders", "selfAccount"].includes(moduleName)) {
    return "dashboard";
  }
  if (currentStaff?.isDispatcher && !["dashboard", "orders", "bOrders", "selfAccount"].includes(moduleName)) {
    return "dashboard";
  }
  return document.querySelector(`#${moduleName}Module`) ? moduleName : "dashboard";
}

function filteredProducts() {
  const searchSkus = parseSkuList(activeQuery).map((sku) => sku.toLowerCase());
  return products.filter((product) => {
    const price = Number(product.price || 0);
    const matchesSku = !searchSkus.length || searchSkus.includes(String(product.sku).toLowerCase());
    const matchesMin = productMinPrice === null || price >= productMinPrice;
    const matchesMax = productMaxPrice === null || price <= productMaxPrice;
    return matchesSku && matchesMin && matchesMax;
  });
}

function render() {
  const currentIds = new Set(products.map((product) => product.id));
  for (const id of selectedProductIds) {
    if (!currentIds.has(id)) selectedProductIds.delete(id);
  }
  const list = sortedProducts(filteredProducts());
  const body = $("#productTableBody");

  body.innerHTML = list.map((product) => `
    <tr data-id="${escapeHtml(product.id)}" class="${selectedProductIds.has(product.id) ? "selected-row" : ""}">
      <td><input class="row-select" type="checkbox" ${selectedProductIds.has(product.id) ? "checked" : ""} /></td>
      <td>
        ${product.image
          ? `<img class="table-image table-detail-trigger" data-action="detail" src="${escapeHtml(product.image)}" alt="${escapeHtml(product.title)}">`
          : '<span class="image-placeholder">□</span>'}
      </td>
      <td><span class="table-title table-detail-trigger" data-action="detail">${escapeHtml(product.title || "未命名商品")}</span></td>
      <td><span class="table-sku">${escapeHtml(product.sku)}</span></td>
      <td><span class="table-msku">${escapeHtml(product.msku || `MD${String(product.sku).slice(-5)}`)}</span></td>
      <td>${escapeHtml(product.category || "")}</td>
      <td>${Number(product.price || 0).toFixed(2)}</td>
      <td><span class="source-tag">Walmart</span></td>
      <td><span class="stock-tag ${String(product.stockStatus || "有货") === "缺货" ? "out" : ""}">${escapeHtml(product.stockStatus || "有货")}</span></td>
      <td><span class="table-note">${escapeHtml(product.note || "")}</span></td>
      <td>
        ${currentStaff?.isAdmin ? `
          <button class="table-action ${String(product.stockStatus || "有货") === "缺货" ? "stock-in-action" : "stock-out-action"}" data-action="toggle-stock">${String(product.stockStatus || "有货") === "缺货" ? "恢复有货" : "缺货"}</button>
          <button class="table-action" data-action="edit">✎ 修改</button>
          <button class="table-action" data-action="delete-one">♧ 删除</button>
        ` : ""}
      </td>
    </tr>
  `).join("");

  $("#emptyState").hidden = list.length > 0;
  $(".product-table-wrap").hidden = list.length === 0;
  $("#selectAllProducts").checked = list.length > 0 && list.every((product) => selectedProductIds.has(product.id));
  updateSelectionCount();
  updateStats(list.length);
}

function hasActiveProductFilters() {
  return Boolean(activeQuery.trim()) || productMinPrice !== null || productMaxPrice !== null;
}

function updateStats(visibleCount = products.length) {
  if ($("#storageText")) $("#storageText").textContent = `${products.length} 件商品`;
  if ($("#productTotalCount")) {
    $("#productTotalCount").textContent = hasActiveProductFilters()
      ? `共 ${visibleCount} / ${products.length} 个产品`
      : `共 ${products.length} 个产品`;
  }
}

function updateSelectionCount() {
  $("#selectionCount").textContent = `已选择 ${selectedProductIds.size} 件`;
}

function selectedProducts() {
  return products.filter((product) => selectedProductIds.has(product.id));
}

function canManageFinanceMoney() {
  return Boolean(currentStaff?.isSuperAdmin || currentStaff?.isFinance);
}

function canManageBOrderGiftCodes() {
  return Boolean(currentStaff?.isSuperAdmin || currentStaff?.isDispatcher);
}

function canUseBOrderReviews() {
  return Boolean(currentStaff?.isDispatcher);
}

function setText(selector, value) {
  const element = $(selector);
  if (element) element.textContent = value;
}

function dashboardRecentRow(title, meta, value) {
  return `
    <div class="dashboard-recent-row">
      <div>
        <strong>${escapeHtml(title || "-")}</strong>
        <span>${escapeHtml(meta || "")}</span>
      </div>
      <b>${escapeHtml(value || "")}</b>
    </div>
  `;
}

function dashboardInvitationRow(item) {
  const creator = item.createdByStaffName || "未记录客服";
  const customer = item.used
    ? `${item.usedByCompanyName || "无公司名"} · ${item.usedByUsername || "未知客户"}`
    : "未注册";
  const createdAt = item.createdAt ? new Date(item.createdAt).toLocaleString("zh-CN") : "-";
  return `
    <div class="dashboard-invitation-row">
      <div>
        <strong>${escapeHtml(item.code)}</strong>
        <span>生成客服：${escapeHtml(creator)} · ${escapeHtml(createdAt)}</span>
        <span>注册客户：${escapeHtml(customer)}</span>
      </div>
      <b class="${item.used ? "used" : ""}">${item.used ? "已注册" : "未使用"}</b>
    </div>
  `;
}

function dashboardCustomerBalanceRow(customer) {
  const balance = Number(customer.balance || 0);
  const serviceText = customer.serviceStaffName ? `归属客服：${customer.serviceStaffName}` : "未分配客服";
  const levelClass = balance <= 10 ? "critical" : balance <= 20 ? "low" : "";
  const levelText = balance <= 10 ? "余额紧张" : balance <= 20 ? "低余额" : "正常";
  return `
    <div class="dashboard-balance-row ${levelClass}">
      <div>
        <strong>${escapeHtml(customer.companyName || customer.username || "-")}</strong>
        <span>${escapeHtml(customer.username || "-")} · ${escapeHtml(serviceText)}</span>
      </div>
      <div class="dashboard-balance-actions">
        <em>${escapeHtml(levelText)}</em>
        <b>${balance.toFixed(2)}</b>
        <button
          class="table-action-button dashboard-reminder-button"
          type="button"
          data-copy-balance-reminder="${escapeHtml(customer.id || "")}"
        >复制提醒</button>
      </div>
    </div>
  `;
}

function dashboardRechargeReminderText(customer) {
  const companyName = customer.companyName || customer.username || "客户";
  const balance = Number(customer.balance || 0).toFixed(2);
  return `${companyName}您好，当前积分余额为 ${balance}。为避免赠品订单处理受到影响，请及时安排充值，谢谢。`;
}

function giftOrderHasAmazonNumber(order) {
  return Boolean(String(order?.amazonOrderNumber || "").trim());
}

function giftOrderBelongsToCurrentDispatcher(order) {
  if (!currentStaff?.isDispatcher) return true;
  return order?.dispatcherStaffId === currentStaff.id;
}

function visibleGiftOrdersWithAmazon() {
  return giftOrders.filter((order) =>
    giftOrderHasAmazonNumber(order) && giftOrderBelongsToCurrentDispatcher(order)
  );
}

function visibleGiftOrdersMissingAmazon() {
  return giftOrders.filter((order) =>
    order.giftCode && !giftOrderHasAmazonNumber(order)
  );
}

function visibleUnusedGiftCodeCount() {
  return bOrders.reduce((total, order) => {
    const codes = Array.isArray(order.giftCodes) ? order.giftCodes : [];
    return total + codes.filter((item) => !item?.used).length;
  }, 0);
}

function buildServiceUnsentAsinRows() {
  const rowsByAsinCustomer = new Map();
  bOrders.forEach((order) => {
    const asin = String(order.asin || "-").trim() || "-";
    const customerName = order.companyName || order.customerUsername || "-";
    const codes = Array.isArray(order.giftCodes) ? order.giftCodes : [];
    const unsent = codes.filter((item) => !item?.used).length;
    if (!unsent) return;
    const rowKey = `${asin}::${customerName}`;
    const row = rowsByAsinCustomer.get(rowKey) || {
      asin,
      customerName,
      unsent: 0
    };
    row.unsent += unsent;
    rowsByAsinCustomer.set(rowKey, row);
  });

  return [...rowsByAsinCustomer.values()]
    .sort((a, b) => a.asin.localeCompare(b.asin) || a.customerName.localeCompare(b.customerName));
}

function renderServiceUnsentAsinRows() {
  const body = $("#dashboardServiceUnsentAsinBody");
  if (!body) return;
  const rows = buildServiceUnsentAsinRows();
  body.innerHTML = rows.map((row) => `
    <tr>
      <td><strong>${escapeHtml(row.asin)}</strong></td>
      <td>${escapeHtml(row.customerName)}</td>
      <td><b>${row.unsent}</b></td>
    </tr>
  `).join("") || "<tr><td colspan=\"3\">暂无未送出赠品。</td></tr>";
}

function renderDashboard() {
  if (!$("#dashboardModule")) return;
  const categoryCount = new Set(products.map((product) => product.category).filter(Boolean)).size;
  const inStockCount = products.filter((product) => String(product.stockStatus || "有货").includes("有货")).length;
  const pricedProducts = products.filter((product) => Number.isFinite(Number(product.price)));
  const averagePrice = pricedProducts.length
    ? pricedProducts.reduce((total, product) => total + Number(product.price || 0), 0) / pricedProducts.length
    : 0;

  const today = new Date().toDateString();
  const giftPending = giftOrders.filter((order) => order.status !== "completed").length;
  const giftCompleted = giftOrders.filter((order) => giftOrderHasAmazonNumber(order)).length;
  const dispatcherSentOrders = visibleGiftOrdersWithAmazon();
  const missingAmazonGiftOrders = visibleGiftOrdersMissingAmazon();
  const giftToday = giftOrders.filter((order) =>
    order.createdAt && new Date(order.createdAt).toDateString() === today
  ).length;
  const chargedGiftOrders = giftOrders.filter((order) => order.pointsCharged).length;
  const financeCustomers = dashboardFinance.customers || [];
  const financeTransactions = dashboardFinance.transactions || [];
  const invitationTotal = dashboardInvitations.length;
  const invitationUsed = dashboardInvitations.filter((item) => item.used).length;
  const invitationUnused = invitationTotal - invitationUsed;
  const financeBalance = financeCustomers.reduce((total, customer) => total + Number(customer.balance || 0), 0);
  const financeRecharge = financeCustomers.reduce((total, customer) => total + Number(customer.totalRecharge || 0), 0);
  const financeDebit = financeCustomers.reduce((total, customer) => total + Number(customer.totalDebit || 0), 0);
  const sortedFinanceCustomers = financeCustomers
    .slice()
    .sort((a, b) => Number(a.balance || 0) - Number(b.balance || 0));
  const lowBalanceCustomers = sortedFinanceCustomers.filter((customer) => Number(customer.balance || 0) <= 20);
  const lowestBalance = sortedFinanceCustomers.length ? Number(sortedFinanceCustomers[0].balance || 0) : 0;

  const bOrderQuantity = bOrders.reduce((total, order) => total + Number(order.quantity || 0), 0);
  const bCompanyCount = new Set(bOrders.map((order) => order.companyName).filter(Boolean)).size;
  const giftCodeTotal = bOrders.reduce((total, order) => total + (Array.isArray(order.giftCodes) ? order.giftCodes.length : 0), 0);
  const giftCodeUsed = bOrders.reduce((total, order) =>
    total + (Array.isArray(order.giftCodes) ? order.giftCodes.filter((item) => item?.used).length : 0), 0);
  const giftCodeUnused = visibleUnusedGiftCodeCount();

  setText("#dashboardProductTotal", products.length);
  setText("#dashboardProductSub", `有货 ${inStockCount} 个 · 分类 ${categoryCount} 个`);
  setText("#dashboardGiftPending", giftPending);
  setText("#dashboardGiftSub", `全部赠品订单 ${giftOrders.length} 条`);
  setText("#dashboardDispatcherUnsent", giftCodeUnused);
  setText("#dashboardDispatcherMissingAmazon", missingAmazonGiftOrders.length);
  setText("#dashboardDispatcherSent", dispatcherSentOrders.length);
  setText("#dashboardBOrderTotal", bOrders.length);
  setText("#dashboardBOrderSub", `下单总数量 ${bOrderQuantity}`);
  setText("#dashboardFinanceBalance", financeBalance.toFixed(2));
  setText("#dashboardFinanceSub", `充值 ${financeRecharge.toFixed(2)} · 扣款 ${financeDebit.toFixed(2)}`);
  setText("#dashboardAveragePrice", money(averagePrice));
  setText("#dashboardInStock", inStockCount);
  setText("#dashboardCategoryCount", categoryCount);
  setText("#dashboardGiftToday", giftToday);
  setText("#dashboardGiftCompleted", giftCompleted);
  setText("#dashboardGiftChargedCount", chargedGiftOrders);
  setText("#dashboardBQuantity", bOrderQuantity);
  setText("#dashboardBCompanyCount", bCompanyCount);
  setText("#dashboardGiftCodeTotal", giftCodeTotal);
  setText("#dashboardGiftCodeUsed", giftCodeUsed);
  setText("#dashboardFinanceTotalBalance", financeBalance.toFixed(2));
  setText("#dashboardFinanceTotalRecharge", financeRecharge.toFixed(2));
  setText("#dashboardFinanceTotalDebit", financeDebit.toFixed(2));
  setText("#dashboardInvitationTotal", invitationTotal);
  setText("#dashboardInvitationUsed", invitationUsed);
  setText("#dashboardInvitationUnused", invitationUnused);
  setText("#dashboardBalanceCustomerCount", sortedFinanceCustomers.length);
  setText("#dashboardLowBalanceCustomerCount", lowBalanceCustomers.length);
  setText("#dashboardLowestBalance", lowestBalance.toFixed(2));

  const balancePanel = $("#dashboardCustomerBalancePanel");
  if (balancePanel) {
    const canSeeBalances = currentStaff?.isService || currentStaff?.isAdmin || currentStaff?.isFinance;
    balancePanel.hidden = !canSeeBalances;
  }
  $$("[data-dashboard-balance-finance-button]").forEach((button) => {
    button.hidden = !(currentStaff?.isAdmin || currentStaff?.isFinance);
  });

  $("#dashboardRecentProducts").innerHTML = sortedProducts(products).slice(0, 5).map((product) =>
    dashboardRecentRow(product.title || "未命名商品", `SKU ${product.sku || "-"} · ${product.category || "未分类"}`, money(product.price))
  ).join("") || "<p class=\"dashboard-empty\">暂无产品。</p>";

  $("#dashboardRecentGiftOrders").innerHTML = [...giftOrders]
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .slice(0, 5)
    .map((order) => dashboardRecentRow(
      order.id,
      `${order.companyName || "无公司名"} · ${orderStatusLabel(order.status)}`,
      order.pointsCharged ? "已扣积分" : "未扣积分"
    ))
    .join("") || "<p class=\"dashboard-empty\">暂无赠品订单。</p>";

  $("#dashboardRecentFinance").innerHTML = financeTransactions
    .slice(0, 5)
    .map((transaction) => dashboardRecentRow(
      transaction.companyName || "无公司名",
      financeTypeLabel(transaction.type),
      Number(transaction.amount || 0).toFixed(2)
    ))
    .join("") || "<p class=\"dashboard-empty\">暂无财务流水。</p>";

  $("#dashboardInvitationDetails").innerHTML = dashboardInvitations
    .slice(0, 6)
    .map(dashboardInvitationRow)
    .join("") || "<p class=\"dashboard-empty\">暂无客服邀请码。</p>";

  $("#dashboardCustomerBalances").innerHTML = sortedFinanceCustomers
    .slice(0, 8)
    .map(dashboardCustomerBalanceRow)
    .join("") || "<p class=\"dashboard-empty\">暂无客户余额。</p>";

  $("#dashboardRecentBOrders").innerHTML = [...bOrders]
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .slice(0, 5)
    .map((order) => dashboardRecentRow(
      order.id,
      `${order.companyName || "无公司名"} · ASIN ${order.asin || "-"}`,
      `${Number(order.quantity || 0)} 件`
    ))
    .join("") || "<p class=\"dashboard-empty\">暂无 B品订单。</p>";

  const dispatcherSentList = $("#dashboardDispatcherSentOrders");
  if (dispatcherSentList) {
    dispatcherSentList.innerHTML = dispatcherSentOrders
      .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0))
      .slice(0, 8)
      .map((order) => dashboardRecentRow(
        order.id,
        `${order.companyName || "无公司名"} · ${order.giftCode || "-"} · ${order.amazonOrderNumber || "-"}`,
        order.dispatcherStaffName || "已送出"
      ))
      .join("") || "<p class=\"dashboard-empty\">暂无已送出订单。</p>";
  }

  const missingAmazonList = $("#dashboardMissingAmazonOrders");
  if (missingAmazonList) {
    missingAmazonList.innerHTML = missingAmazonGiftOrders
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, 8)
      .map((order) => dashboardRecentRow(
        order.id,
        `${order.companyName || "无公司名"} · 邀请码 ${order.giftCode || "-"}`,
        order.msku || order.title || "-"
      ))
      .join("") || "<p class=\"dashboard-empty\">暂无待填亚马逊单号订单。</p>";
  }

  renderServiceUnsentAsinRows();
}

function renderInvitationRows(targetSelector, invitations) {
  $(targetSelector).innerHTML = (invitations || []).map((item) => `
    <div class="invitation-row">
      <div>
        <strong>${escapeHtml(item.code)}</strong>
        <span class="invitation-status ${item.used ? "used" : ""}">
          ${item.used ? "已使用" : "未使用"}
          ${item.createdByStaffName ? ` · ${escapeHtml(item.createdByStaffName)}` : ""}
        </span>
      </div>
      <button
        class="copy-code-button"
        data-copy-code="${escapeHtml(item.code)}"
        type="button"
        ${item.used ? "disabled" : ""}
      >${item.used ? "不可复制" : "复制"}</button>
    </div>
  `).join("") || "<p>暂无邀请码</p>";
}

async function loadServiceInvitations() {
  if (!currentStaff?.isService) return;
  const data = await requestJson("/api/invitations");
  renderInvitationRows("#dashboardInvitationList", data.invitations || []);
}

async function loadDashboard() {
  try {
    const skipProducts = currentStaff?.isService || currentStaff?.isDispatcher || currentStaff?.isFinance;
    const canViewFinance = currentStaff?.isService || currentStaff?.isAdmin || currentStaff?.isFinance;
    const canViewInvitations = currentStaff?.isAdmin;
    const requests = [
      skipProducts ? Promise.resolve({ products: [] }) : requestJson("/api/products"),
      requestJson("/api/orders"),
      requestJson("/api/b-orders"),
      canViewFinance ? requestJson("/api/dashboard-finance") : Promise.resolve({ customers: [], transactions: [] }),
      canViewInvitations ? requestJson("/api/invitations") : Promise.resolve({ invitations: [] })
    ];
    const [productData, giftOrderData, bOrderData, financeData, invitationData] = await Promise.all(requests);
    products = skipProducts ? [] : Array.isArray(productData.products) ? productData.products : [];
    giftOrders = Array.isArray(giftOrderData.orders) ? giftOrderData.orders : [];
    bOrders = Array.isArray(bOrderData.orders) ? bOrderData.orders : [];
    dashboardFinance = {
      customers: Array.isArray(financeData.customers) ? financeData.customers : [],
      transactions: Array.isArray(financeData.transactions) ? financeData.transactions : []
    };
    dashboardInvitations = Array.isArray(invitationData.invitations) ? invitationData.invitations : [];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
    render();
    renderOrders();
    renderBOrders();
    renderDashboard();
    await loadServiceInvitations();
  } catch (error) {
    renderDashboard();
    showToast(`仪表盘读取失败：${error.message}`);
  }
}

function openModal(id) {
  $$(".modal-backdrop").forEach((modal) => { modal.hidden = true; });
  $(`#${id}`).hidden = false;
  document.body.style.overflow = "hidden";
}

function giftShareUrl(shareId) {
  const protocol = ["http:", "https:"].includes(location.protocol)
    ? location.protocol
    : "http:";
  const hostname = location.hostname.toLowerCase();
  const encodedId = encodeURIComponent(shareId);
  if (hostname === "zyamz.com" || hostname.endsWith(".zyamz.com")) {
    return `${protocol}//go.zyamz.com/${encodedId}`;
  }
  const origin = ["http:", "https:"].includes(location.protocol)
    ? location.origin
    : "http://127.0.0.1:8000";
  return `${origin}/gift/${encodedId}`;
}

function closeModals() {
  $$(".modal-backdrop").forEach((modal) => { modal.hidden = true; });
  document.body.style.overflow = "";
}

function openImagePreview(src, title = "图片预览", caption = "") {
  if (!src) return;
  $("#bOrderLargeImage").src = src;
  $("#bOrderLargeImage").alt = title;
  $("#bOrderImageTitle").textContent = title;
  $("#bOrderImageNumber").textContent = caption;
  openModal("bOrderImageModal");
}

function showToast(message) {
const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
}

function openEditor(product) {
  if (!currentStaff?.isAdmin) return showToast("只有管理员可以修改产品");
  $("#editId").value = product.id || "";
  $("#editSku").value = product.sku || "";
  $("#titleInput").value = product.title || "";
  $("#categoryInput").value = product.category || "";
  $("#priceInput").value = product.price || "";
  $("#imageInput").value = product.image || "";
  editingImages = [...new Set([product.image, ...(product.images || [])].filter(Boolean))].slice(0, 6);
  $("#descriptionInput").value = product.description || "";
  $("#deleteButton").hidden = !product.id;
  updateImagePreview(product.image);
  openModal("editorModal");
  setTimeout(() => $("#titleInput").focus(), 50);
}

function updateImagePreview(url) {
  const preview = $("#imagePreview");
  preview.innerHTML = url
    ? `<img src="${escapeHtml(url)}" alt="商品图片预览">`
    : "<span>添加商品图片</span>";
}

function getProduct(id) {
  return products.find((product) => product.id === id);
}

function showDetail(product) {
  const walmartUrl = `https://www.walmart.com/ip/${encodeURIComponent(product.sku)}`;
  const images = [...new Set([product.image, ...(product.images || [])].filter(Boolean))].slice(0, 6);
  const imageStats = product.imageStats || {};
  const attempted = Number(imageStats.attempted || imageStats.candidates || images.length);
  const success = Number(imageStats.success ?? images.length);
  const successRate = attempted ? Math.round(success / attempted * 1000) / 10 : 0;
  $("#detailContent").innerHTML = `
    <div class="detail-layout">
      <div class="detail-gallery">
        <div class="detail-image">
          ${images[0]
          ? `<img src="${escapeHtml(images[0])}" alt="${escapeHtml(product.title)}">`
          : '<span class="image-placeholder">□</span>'}
        </div>
        ${images.length > 1 ? `
          <div class="detail-thumbnails">
            ${images.map((image, index) => `
              <button type="button" class="detail-thumbnail ${index === 0 ? "active" : ""}" data-detail-image="${escapeHtml(image)}">
                <img src="${escapeHtml(image)}" alt="${index === 0 ? "主图" : `副图 ${index}`}">
              </button>
            `).join("")}
          </div>
        ` : ""}
      </div>
      <div class="detail-info">
        <span class="product-sku">WALMART SKU · ${escapeHtml(product.sku)}</span>
        <h2>${escapeHtml(product.title)}</h2>
        <div class="detail-price">${money(product.price)}</div>
        <p class="detail-image-stats">图片：${success}/${attempted} 成功 · 成功率 ${successRate}% · 失败 ${Number(imageStats.failed || 0)} · 重复 ${Number(imageStats.duplicates || 0)}</p>
        <p class="detail-description">${escapeHtml(product.description || "暂无商品描述。")}</p>
        <div class="detail-buttons">
          ${currentStaff?.isAdmin
            ? `<button class="button primary" data-detail-action="edit" data-id="${escapeHtml(product.id)}">编辑资料</button>`
            : ""}
          <a class="button ghost" href="${walmartUrl}" target="_blank" rel="noreferrer">打开 Walmart</a>
        </div>
      </div>
    </div>
  `;
  openModal("detailModal");
}

async function requestJson(url, options = {}) {
  const token = localStorage.getItem(ADMIN_TOKEN_KEY);
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "本地采集脚本请求失败");
  return data;
}

function switchModule(moduleName) {
  const navButton = document.querySelector(`.module-nav-item[data-module="${moduleName}"]`);
  if (navButton?.hidden || (navButton?.matches("[data-hide-for-service]") && currentStaff?.isService)) {
    moduleName = "dashboard";
  }
  const adminModules = ["staffUsers", "customerAccounts", "invitations"];
  if (adminModules.includes(moduleName) && !currentStaff?.isAdmin) {
    showToast("只有管理员可以查看该页面");
    moduleName = "selfAccount";
  }
  if (moduleName === "finance" && !(currentStaff?.isAdmin || currentStaff?.isFinance)) {
    showToast("只有管理员或财务可以查看财务页面");
    moduleName = "selfAccount";
  }
  if (moduleName === "auditLogs" && !(currentStaff?.isAdmin || currentStaff?.isFinance)) {
    showToast("只有管理员或财务可以查看操作日志");
    moduleName = "selfAccount";
  }
  if (currentStaff?.isFinance && !["dashboard", "orders", "bOrders", "finance", "auditLogs", "selfAccount"].includes(moduleName)) {
    showToast("财务账号只能查看仪表盘、订单、财务管理和操作日志");
    moduleName = "finance";
  }
  if (currentStaff?.isService && !["dashboard", "orders", "bOrders", "selfAccount"].includes(moduleName)) {
    showToast("客服账号只能查看仪表盘、赠品订单和 B品订单");
    moduleName = "dashboard";
  }
  if (currentStaff?.isDispatcher && !["dashboard", "orders", "bOrders", "selfAccount"].includes(moduleName)) {
    showToast("放单员只能查看仪表盘、赠品订单、B品订单和我的账号");
    moduleName = "dashboard";
  }
  localStorage.setItem(ADMIN_ACTIVE_MODULE_KEY, moduleName);
  $$(".module-nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.module === moduleName);
  });
  $$(".module-page").forEach((page) => page.classList.remove("active"));
  $(`#${moduleName}Module`).classList.add("active");
  if (moduleName === "dashboard") loadDashboard();
  if (moduleName === "orders") loadOrders();
  if (moduleName === "bOrders") loadBOrders();
  if (moduleName === "selfAccount") prepareSelfAccountPage();
  if (moduleName === "staffUsers") loadStaffUsers();
  if (moduleName === "customerAccounts") loadCustomers();
  if (moduleName === "invitations") loadInvitations();
  if (moduleName === "finance") loadFinance();
  if (moduleName === "auditLogs") loadAuditLogs();
}

$$(".module-nav-item").forEach((button) => {
  button.addEventListener("click", () => switchModule(button.dataset.module));
});

$$("[data-account-module]").forEach((button) => {
  button.addEventListener("click", () => switchModule(button.dataset.accountModule));
});

$("#refreshDashboardButton").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = "刷新中...";
  try {
    await loadDashboard();
    showToast("仪表盘已刷新");
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
});

$$("[data-dashboard-jump]").forEach((button) => {
  button.addEventListener("click", () => switchModule(button.dataset.dashboardJump));
});

function orderStatusLabel(status) {
  return status === "completed" ? "已处理" : "待处理";
}

function giftOrderFieldLabel(field) {
  return field === "amazonOrderNumber"
    ? "亚马逊订单号"
    : field === "trackingNumber"
      ? "物流单号"
      : "渠道";
}

function validateGiftOrderField(field, value) {
  const text = String(value || "").trim();
  if (!text) throw new Error(`请输入${giftOrderFieldLabel(field)}`);
  if (field === "amazonOrderNumber" && !/^\d{3}-\d{7}-\d{7}$/.test(text)) {
    throw new Error("亚马逊订单号格式必须为 113-0360122-1750607");
  }
  return text;
}

function renderGiftOrderField(order, field, placeholder, extraClass = "") {
  const recordId = order.recordId || order.id;
  const value = String(order[field] || "");
  const filled = Boolean(value.trim());
  const inputClass = field === "amazonOrderNumber"
    ? "amazon-order-input"
    : `order-inline-input${extraClass ? ` ${extraClass}` : ""}`;
  return `
    <div
      class="order-edit-field ${filled ? "locked" : "draft"}"
      data-order-edit-wrap
      data-order-record-id="${escapeHtml(recordId)}"
      data-order-field="${escapeHtml(field)}"
      data-original-value="${escapeHtml(value)}"
    >
      <input
        class="${inputClass}"
        data-order-edit-input
        value="${escapeHtml(value)}"
        placeholder="${escapeHtml(placeholder)}"
        maxlength="${field === "amazonOrderNumber" ? "19" : "100"}"
        ${field === "amazonOrderNumber" ? 'inputmode="numeric" spellcheck="false"' : ""}
        ${filled ? "readonly" : ""}
      />
      <div class="order-edit-actions">
        <button type="button" class="table-action order-field-edit-trigger" data-order-field-action="edit" ${filled ? "" : "hidden"}>修改</button>
      </div>
    </div>
  `;
}

function syncGiftOrderSelection() {
  selectedGiftOrderIds.clear();
  $$(".gift-order-select:checked").forEach((checkbox) => {
    selectedGiftOrderIds.add(checkbox.value);
  });
  $("#selectedGiftOrderCount").textContent = `已选择 ${selectedGiftOrderIds.size} 条`;
  const checkboxes = $$(".gift-order-select");
  $("#selectAllGiftOrders").checked =
    checkboxes.length > 0 && checkboxes.every((checkbox) => checkbox.checked);
}

function filteredGiftOrders() {
  const keyword = giftOrderQuery.trim().toLowerCase();
  if (!keyword) return giftOrders;
  return giftOrders.filter((order) => {
    const text = [
      order.id,
      order.recordId,
      order.title,
      order.asin,
      order.sku,
      order.msku,
      order.price,
      order.companyName,
      order.amazonOrderNumber,
      order.trackingNumber,
      order.channel,
      order.giftCode,
      order.dispatcherStaffName,
      order.recipient,
      order.shippingAddress,
      order.phone,
      order.createdAt,
      order.status,
      order.pointsCharged ? "已扣积分" : "未扣积分"
    ].filter(Boolean).join(" ").toLowerCase();
    return text.includes(keyword);
  });
}

function renderOrders() {
  const orders = filteredGiftOrders();
  const today = new Date().toDateString();
  const skuHeader = $("#giftOrderSkuHeader");
  if (skuHeader) skuHeader.textContent = currentStaff?.isService ? "MSKU" : "SKU";
  $("#orderTotalCount").textContent = orders.length;
  $("#orderPendingCount").textContent = orders.filter((order) => order.status === "pending").length;
  $("#orderTodayCount").textContent = orders.filter(
    (order) => new Date(order.createdAt).toDateString() === today
  ).length;
  selectedGiftOrderIds.clear();
  $("#selectedGiftOrderCount").textContent = "已选择 0 条";
  $("#selectAllGiftOrders").checked = false;
  $("#ordersEmpty").hidden = orders.length > 0;
  $("#ordersEmpty").textContent = giftOrderQuery ? "没有匹配的赠品订单。" : "暂时还没有赠品领取订单。";
  $("#orderTableBody").innerHTML = orders.map((order) => `
      <tr>
        <td class="order-checkbox-cell">
          <input class="gift-order-select" type="checkbox" value="${escapeHtml(order.recordId || order.id)}" />
        </td>
        <td>${escapeHtml(order.id)}</td>
        <td>${order.orderImage ? `
          <button class="b-order-image-button" type="button" data-gift-order-image="${escapeHtml(order.recordId || order.id)}" data-image-kind="main" aria-label="查看订单 ${escapeHtml(order.id)} 主图">
            <img src="${escapeHtml(order.orderImage)}" alt="B品订单主图">
          </button>
        ` : "暂无图片"}</td>
        <td class="order-asin-cell">${escapeHtml(order.asin || "-")}</td>
        <td>${order.image ? `
          <button class="b-order-image-button" type="button" data-gift-order-image="${escapeHtml(order.recordId || order.id)}" data-image-kind="product" aria-label="查看订单 ${escapeHtml(order.id)} 商品图片">
            <img src="${escapeHtml(order.image)}" alt="赠品商品图片">
          </button>
        ` : "暂无图片"}</td>
        <td class="order-product-title">${escapeHtml(order.title)}</td>
        <td class="gift-order-sku-cell">${escapeHtml(currentStaff?.isService ? (order.msku || "-") : order.sku)}</td>
        <td>$${Number(order.price || 0).toFixed(2)}</td>
        <td class="order-company-cell">${escapeHtml(order.companyName || "-")}</td>
        <td class="order-gift-code">
          <strong>${escapeHtml(order.msku || order.giftCode || "-")}</strong>
          <small>${order.dispatcherStaffName || order.giftOrderCreatedByStaffName ? `放单员：${escapeHtml(order.dispatcherStaffName || order.giftOrderCreatedByStaffName)}` : "未放单"}</small>
        </td>
        <td class="order-input-cell amazon-order-cell">
          ${renderGiftOrderField(order, "amazonOrderNumber", "113-0360122-1750607")}
        </td>
        <td class="order-input-cell">
          ${renderGiftOrderField(order, "trackingNumber", "输入物流单号")}
        </td>
        <td class="order-input-cell">
          ${renderGiftOrderField(order, "channel", "输入渠道", "order-channel-input")}
        </td>
        <td class="order-recipient-cell">${escapeHtml(order.recipient || "-")}</td>
        <td class="order-address">${escapeHtml(order.shippingAddress || "-")}</td>
        <td class="order-phone-cell">${escapeHtml(order.phone || "-")}</td>
        <td class="order-time-cell">${new Date(order.createdAt).toLocaleString("zh-CN")}</td>
        <td class="order-status-cell">
          <span class="order-status ${escapeHtml(order.status)}">${orderStatusLabel(order.status)}</span>
          <span class="payment-status ${order.pointsCharged ? "paid" : "unpaid"}">${order.pointsCharged ? "已扣积分" : "未扣积分"}</span>
        </td>
        <td>
          ${order.status === "pending"
            ? `<button class="table-action" data-order-action="complete" data-id="${escapeHtml(order.recordId || order.id)}">标记已处理</button>`
            : ""}
          ${currentStaff?.isAdmin ? `
            <button class="table-action" data-order-action="edit" data-id="${escapeHtml(order.recordId || order.id)}">修改</button>
            <button class="table-action delete-action" data-order-action="delete" data-id="${escapeHtml(order.recordId || order.id)}">删除</button>
          ` : ""}
        </td>
      </tr>
    `).join("");
}

async function loadOrders() {
  try {
    const data = await requestJson("/api/orders");
    giftOrders = data.orders || [];
    renderOrders();
  } catch (error) {
    showToast(`订单读取失败：${error.message}`);
  }
}

$("#refreshOrdersButton").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = "刷新中...";
  try {
    await loadOrders();
    showToast("赠品订单已刷新");
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
});

function applyGiftOrderSearch() {
  giftOrderQuery = $("#giftOrderSearchInput").value;
  renderOrders();
}

$("#giftOrderSearchButton").addEventListener("click", applyGiftOrderSearch);
$("#giftOrderSearchInput").addEventListener("keydown", (event) => {
  if (event.key === "Enter") applyGiftOrderSearch();
});
$("#giftOrderSearchResetButton").addEventListener("click", () => {
  giftOrderQuery = "";
  $("#giftOrderSearchInput").value = "";
  renderOrders();
});

$("#selectAllGiftOrders").addEventListener("change", (event) => {
  $$(".gift-order-select").forEach((checkbox) => {
    checkbox.checked = event.target.checked;
  });
  syncGiftOrderSelection();
});

$("#orderTableBody").addEventListener("change", (event) => {
  if (event.target.matches(".gift-order-select")) syncGiftOrderSelection();
});

async function saveGiftOrderInlineField(wrap) {
  const input = wrap.querySelector("[data-order-edit-input]");
  const field = wrap.dataset.orderField;
  const id = wrap.dataset.orderRecordId;
  const originalValue = wrap.dataset.originalValue || "";
  const rawValue = String(input.value || "").trim();
  if (rawValue === originalValue) {
    input.readOnly = Boolean(originalValue);
    wrap.classList.toggle("locked", Boolean(originalValue));
    wrap.classList.toggle("draft", !originalValue);
    wrap.classList.remove("editing");
    return;
  }
  if (!rawValue) {
    input.value = originalValue;
    input.readOnly = Boolean(originalValue);
    wrap.classList.toggle("locked", Boolean(originalValue));
    wrap.classList.toggle("draft", !originalValue);
    wrap.classList.remove("editing");
    return;
  }
  let value;
  try {
    value = validateGiftOrderField(field, rawValue);
  } catch (error) {
    showToast(error.message);
    input.focus();
    return;
  }
  wrap.classList.add("saving");
  input.readOnly = true;
  try {
    const data = await requestJson(`/api/orders/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify({ [field]: value })
    });
    wrap.dataset.originalValue = value;
    wrap.classList.remove("editing", "draft");
    wrap.classList.add("locked");
    if (data.order.status === "completed") {
      await loadOrders();
      showToast("订单信息已完整，已自动标记为处理完成");
    } else {
      await loadOrders();
      showToast(`${giftOrderFieldLabel(field)}已保存`);
    }
  } catch (error) {
    input.readOnly = false;
    showToast(error.message);
  } finally {
    wrap.classList.remove("saving");
  }
}

$("#orderTableBody").addEventListener("click", async (event) => {
  const imageButton = event.target.closest("[data-gift-order-image]");
  if (imageButton) {
    const order = giftOrders.find((item) => (item.recordId || item.id) === imageButton.dataset.giftOrderImage);
    if (!order) return;
    const isProductImage = imageButton.dataset.imageKind === "product";
    const src = isProductImage ? order.image : order.orderImage;
    openImagePreview(
      src,
      isProductImage ? "赠品商品图片" : "B品订单主图",
      `订单号：${order.id}${order.asin ? ` · ASIN：${order.asin}` : ""}`
    );
    return;
  }
  const fieldButton = event.target.closest("[data-order-field-action]");
  if (fieldButton) {
    const wrap = fieldButton.closest("[data-order-edit-wrap]");
    const input = wrap?.querySelector("[data-order-edit-input]");
    if (!wrap || !input || wrap.classList.contains("saving")) return;
    const action = fieldButton.dataset.orderFieldAction;
    if (action === "edit") {
      wrap.classList.add("editing");
      input.readOnly = false;
      input.focus();
      input.select();
      return;
    }
  }
  const button = event.target.closest("[data-order-action]");
  if (!button) return;
  const action = button.dataset.orderAction;
  if (action !== "complete" && !currentStaff?.isAdmin) {
    return showToast("只有管理员可以修改或删除订单");
  }
  const order = giftOrders.find((item) => (item.recordId || item.id) === button.dataset.id);
  if (action === "edit" && order) {
    $("#giftOrderEditId").value = button.dataset.id;
    $("#giftOrderRecipient").value = order.recipient || "";
    $("#giftOrderAddress").value = order.shippingAddress || "";
    $("#giftOrderPhone").value = order.phone || "";
    $("#giftOrderStatus").value = order.status === "completed" ? "completed" : "pending";
    openModal("giftOrderEditorModal");
    return;
  }
  if (action === "delete") {
    if (!confirm("确定删除这条赠品订单吗？此操作无法撤销。")) return;
    try {
      await requestJson(`/api/orders/${encodeURIComponent(button.dataset.id)}`, {
        method: "DELETE"
      });
      await loadOrders();
      showToast("赠品订单已删除");
    } catch (error) {
      showToast(error.message);
    }
    return;
  }
  if (action !== "complete") return;
  try {
    await requestJson(`/api/orders/${encodeURIComponent(button.dataset.id)}`, {
      method: "POST",
      body: JSON.stringify({ status: "completed" })
    });
    await loadOrders();
    showToast("订单已标记为处理完成");
  } catch (error) {
    showToast(error.message);
  }
});

$("#orderTableBody").addEventListener("keydown", async (event) => {
  const input = event.target.closest("[data-order-edit-input]");
  if (!input) return;
  const wrap = input.closest("[data-order-edit-wrap]");
  if (event.key === "Enter" && !input.readOnly) {
    event.preventDefault();
    input.blur();
  }
  if (event.key === "Escape" && wrap.classList.contains("editing")) {
    event.preventDefault();
    input.value = wrap.dataset.originalValue || "";
    input.readOnly = Boolean(wrap.dataset.originalValue);
    wrap.classList.remove("editing");
  }
});

$("#orderTableBody").addEventListener("focusout", async (event) => {
  const input = event.target.closest("[data-order-edit-input]");
  if (!input || input.readOnly) return;
  const wrap = input.closest("[data-order-edit-wrap]");
  if (!wrap || wrap.classList.contains("saving")) return;
  setTimeout(async () => {
    if (wrap.contains(document.activeElement)) return;
    await saveGiftOrderInlineField(wrap);
  }, 0);
});

async function batchUpdateGiftOrders(action) {
  const selected = giftOrders.filter((order) =>
    selectedGiftOrderIds.has(order.recordId || order.id)
  );
  const targets = selected.filter((order) => order.status !== "completed");
  if (!targets.length) {
    showToast("请选择未处理的订单");
    return;
  }
  if (!confirm(`确定将 ${targets.length} 条订单标记为已处理吗？`)) return;
  try {
    const data = await requestJson("/api/orders/batch", {
      method: "POST",
      body: JSON.stringify({
        action,
        ids: targets.map((order) => order.recordId || order.id)
      })
    });
    await loadOrders();
    showToast(`已标记 ${data.updatedCount} 条订单为已处理`);
  } catch (error) {
    showToast(error.message);
  }
}

$("#batchCompleteOrdersButton").addEventListener("click", () => batchUpdateGiftOrders("complete"));

$("#giftOrderEditorForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentStaff?.isAdmin) return showToast("只有管理员可以修改订单");
  try {
    await requestJson(`/api/orders/${encodeURIComponent($("#giftOrderEditId").value)}`, {
      method: "POST",
      body: JSON.stringify({
        recipient: $("#giftOrderRecipient").value,
        shippingAddress: $("#giftOrderAddress").value,
        phone: $("#giftOrderPhone").value,
        status: $("#giftOrderStatus").value
      })
    });
    closeModals();
    await loadOrders();
    showToast("赠品订单已修改");
  } catch (error) {
    showToast(error.message);
  }
});

$("#extensionHelpButton").addEventListener("click", () => {
  showToast("请打开项目中的《安装Chrome采集器说明.txt》");
});

function filteredBOrders() {
  const keyword = bOrderQuery.trim().toLowerCase();
  if (!keyword) return bOrders;
  return bOrders.filter((order) =>
    [order.id, order.companyName, order.asin]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(keyword)
  );
}

function bOrderMskus(order) {
  if (Array.isArray(order.mskus) && order.mskus.length) return order.mskus.join("、");
  if (order.mskuText) return String(order.mskuText);
  return (order.products || [])
    .map((product) => product.msku)
    .filter(Boolean)
    .join("、") || order.msku || "";
}

function bOrderMskuOptions(order) {
  return bOrderMskus(order)
    .split(/[\s,，、;；]+/)
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean)
    .filter((value, index, list) => list.indexOf(value) === index);
}

function formatBOrderReviews(reviews = []) {
  return reviews.map((review, index) =>
    `${index + 1}. ${review.title || ""}\n${review.content || ""}`
  ).join("\n\n");
}

function formatBOrderGiftCodes(codes = []) {
  return codes.map((item, index) => {
    const code = typeof item === "string" ? item : item.code;
    const used = typeof item === "object" && item?.used ? "已使用" : "未使用";
    const dispatcher = typeof item === "object" && item?.dispatcherStaffName
      ? `，放单员：${item.dispatcherStaffName}`
      : "";
    return `${index + 1}. ${code || ""} (${used}${dispatcher})`;
  }).join("\n");
}

function normalizeImageProducts(items = []) {
  return items
    .filter((item) => item && item.image)
    .slice(0, MAX_GIFT_IMAGE_PRODUCTS)
    .map((item) => ({
      msku: String(item.msku || "").trim(),
      title: String(item.title || "").trim(),
      image: String(item.image || "").trim()
    }));
}

function loadCanvasImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片加载失败"));
    image.src = new URL(src, location.origin).href;
  });
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = Infinity) {
  const chars = String(text || "").split("");
  const lines = [];
  let line = "";
  for (const char of chars) {
    const test = line + char;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = char;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  lines.forEach((item, index) => ctx.fillText(item, x, y + index * lineHeight));
  return lines.length * lineHeight;
}

function wrappedLines(ctx, text, maxWidth, maxLines = Infinity) {
  const source = String(text || "");
  const tokens = source.includes(" ")
    ? source.split(/(\s+)/).filter(Boolean)
    : source.split("");
  const lines = [];
  let line = "";
  for (const token of tokens) {
    const test = line + token;
    if (ctx.measureText(test).width > maxWidth && line.trim()) {
      lines.push(line.trim());
      line = token.trimStart();
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line.trim() && lines.length < maxLines) lines.push(line.trim());
  return lines;
}

function drawCenteredWrappedText(ctx, text, centerX, y, maxWidth, lineHeight, maxLines = Infinity) {
  const lines = wrappedLines(ctx, text, maxWidth, maxLines);
  lines.forEach((line, index) => ctx.fillText(line, centerX, y + index * lineHeight));
  return lines.length * lineHeight;
}

function roundedRect(ctx, x, y, width, height, radius) {
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, width, height, radius);
    return;
  }
  const r = Math.min(radius, width / 2, height / 2);
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
}

async function createGiftImageBlob(items, meta = {}) {
  const list = normalizeImageProducts(items);
  if (!list.length) throw new Error("没有可生成图片的商品主图");
  const loaded = await Promise.all(list.map(async (item) => ({
    ...item,
    imageElement: await loadCanvasImage(item.image)
  })));
  const width = 1500;
  const margin = 48;
  const gap = 28;
  const columns = Math.min(3, loaded.length);
  const cardWidth = Math.floor((width - margin * 2 - gap * (columns - 1)) / columns);
  const imageSize = Math.min(330, cardWidth - 48);
  const headerHeight = 150;
  const titleLineHeight = 34;
  const footerHeight = 48;
  const measuredTitleLines = loaded.map((item) => {
    const canvas = document.createElement("canvas");
    const measureCtx = canvas.getContext("2d");
    measureCtx.font = "500 24px Arial, sans-serif";
    const maxWidth = cardWidth - 56;
    const lines = wrappedLines(measureCtx, item.title || "Product", maxWidth);
    return Math.max(1, lines.length);
  });
  const rows = Math.ceil(loaded.length / columns);
  const rowHeights = Array.from({ length: rows }, (_, rowIndex) => {
    const lineCount = Math.max(...measuredTitleLines.slice(rowIndex * columns, rowIndex * columns + columns));
    return 36 + imageSize + 58 + lineCount * titleLineHeight + 54;
  });
  const height = headerHeight + rowHeights.reduce((total, value) => total + value, 0) + gap * Math.max(0, rows - 1) + footerHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f5f7ff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(28, 28, width - 56, height - 56);
  ctx.fillStyle = "#121a2f";
  ctx.font = "700 46px Arial, sans-serif";
  ctx.fillText("Gift Product List", margin, 82);
  ctx.font = "500 24px Arial, sans-serif";
  ctx.fillStyle = "#6b7890";
  const subtitle = [
    (meta.orderId || meta.id) ? `Order: ${meta.orderId || meta.id}` : "",
    meta.asin ? `ASIN: ${meta.asin}` : "",
    `${loaded.length} items`
  ].filter(Boolean).join("  ·  ");
  ctx.fillText(subtitle, margin, 120);

  let rowTop = headerHeight;
  loaded.forEach((item, index) => {
    const row = Math.floor(index / columns);
    const column = index % columns;
    if (column === 0 && row > 0) {
      rowTop += rowHeights[row - 1] + gap;
    }
    const x = margin + column * (cardWidth + gap);
    const y = rowTop;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    roundedRect(ctx, x, y, cardWidth, rowHeights[row], 22);
    ctx.fill();
    ctx.strokeStyle = "#e5ebf5";
    ctx.lineWidth = 2;
    ctx.stroke();
    const imageX = x + (cardWidth - imageSize) / 2;
    const imageY = y + 28;
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(imageX, imageY, imageSize, imageSize);
    ctx.strokeStyle = "#e4e9f2";
    ctx.strokeRect(imageX, imageY, imageSize, imageSize);
    const img = item.imageElement;
    const ratio = Math.min((imageSize - 20) / img.width, (imageSize - 20) / img.height);
    const imgW = img.width * ratio;
    const imgH = img.height * ratio;
    ctx.drawImage(img, imageX + (imageSize - imgW) / 2, imageY + (imageSize - imgH) / 2, imgW, imgH);
    ctx.fillStyle = "#121a2f";
    ctx.font = "700 32px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(item.msku || "-", x + cardWidth / 2, imageY + imageSize + 42);
    ctx.fillStyle = "#48556f";
    ctx.font = "500 24px Arial, sans-serif";
    drawCenteredWrappedText(ctx, item.title || "Product", x + cardWidth / 2, imageY + imageSize + 84, cardWidth - 56, titleLineHeight);
    ctx.textAlign = "left";
  });
  return await new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("图片生成失败")), "image/png");
  });
}

function showGiftImage(blob) {
  if (activeGiftImageUrl) URL.revokeObjectURL(activeGiftImageUrl);
  activeGiftImageBlob = blob;
  activeGiftImageUrl = URL.createObjectURL(blob);
  const reader = new FileReader();
  reader.onload = () => {
    $("#giftImagePreview").src = String(reader.result || "");
  };
  reader.readAsDataURL(blob);
  openModal("giftImageModal");
}

async function copyGiftImageBlob(blob) {
  if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
    throw new Error("当前浏览器不支持直接复制图片，请使用下载图片");
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}

async function generateGiftImageFromProducts(items, meta = {}) {
  const blob = await createGiftImageBlob(items, meta);
  showGiftImage(blob);
  try {
    await copyGiftImageBlob(blob);
    showToast("赠品图片已生成并复制");
  } catch {
    showToast("赠品图片已生成，请点击复制图片或下载");
  }
}

function renderBOrders() {
  const orders = filteredBOrders();
  $("#bOrderTotalCount").textContent = orders.length;
  $("#bOrderQuantityCount").textContent =
    orders.reduce((total, order) => total + Number(order.quantity || 0), 0);
  $("#bOrdersEmpty").hidden = orders.length > 0;
  $("#bOrdersEmpty").textContent = bOrderQuery ? "没有匹配的 B品订单。" : "暂时还没有 B品订单。";
  $("#bOrderTableBody").innerHTML = orders.map((order) => {
      const mskus = bOrderMskus(order);
      const mskuOptions = bOrderMskuOptions(order);
	      const reviewCount = Array.isArray(order.reviews) ? order.reviews.length : 0;
	      const canGenerateGiftImage = Boolean(mskus);
      const canCreateGiftOrder = canManageBOrderGiftCodes() && mskuOptions.length > 0;

      return `
        <tr>
          <td>${escapeHtml(order.id)}</td>
          <td>${escapeHtml(order.asin)}</td>
          <td>${escapeHtml(order.companyName || "-")}</td>
          <td>${order.image ? `
            <button class="b-order-image-button" type="button" data-b-order-image="${escapeHtml(order.id)}" aria-label="查看订单 ${escapeHtml(order.id)} 主图">
              <img src="${escapeHtml(order.image)}" alt="订单 ${escapeHtml(order.id)} 主图">
            </button>
          ` : "暂无图片"}</td>
          <td class="b-order-mskus">${escapeHtml(mskus || "-")}</td>
          <td>${Number(order.quantity || 0)}</td>
          <td>
            ${canCreateGiftOrder ? `
              <div class="b-order-msku-create">
                <select data-b-order-gift-msku-select="${escapeHtml(order.id)}" aria-label="选择赠品 MSKU">
                  ${mskuOptions.map((msku) => `<option value="${escapeHtml(msku)}">${escapeHtml(msku)}</option>`).join("")}
                </select>
                <button class="table-action-button" type="button" data-create-gift-order-msku="${escapeHtml(order.id)}">确定</button>
              </div>
            ` : `<span class="muted-text">${mskuOptions.length ? "无权限" : "无 MSKU"}</span>`}
          </td>
          <td>
            <button
              class="table-action-button"
              type="button"
              data-b-order-reviews="${escapeHtml(order.id)}"
              ${reviewCount ? "" : "disabled"}
            >查看评论(${reviewCount})</button>
          </td>
	          <td>
	            <button
	              class="table-action-button"
	              type="button"
	              data-b-order-gift-image="${escapeHtml(order.id)}"
	              ${canGenerateGiftImage ? "" : "disabled"}
	            >生成图片</button>
	          </td>
          <td>
            ${currentStaff?.isAdmin ? `
              <button class="table-action" data-b-order-action="edit" data-id="${escapeHtml(order.id)}">修改</button>
              <button class="table-action delete-action" data-b-order-action="delete" data-id="${escapeHtml(order.id)}">删除</button>
            ` : ""}
          </td>
        </tr>
      `;
    }).join("");
}

async function loadBOrders() {
  try {
    const data = await requestJson("/api/b-orders");
    bOrders = data.orders || [];
    renderBOrders();
  } catch (error) {
    showToast(`B品订单读取失败：${error.message}`);
  }
}

$("#refreshBOrdersButton").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = "刷新中...";
  try {
    await loadBOrders();
    showToast("B品订单已刷新");
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
});

function applyBOrderSearch() {
  bOrderQuery = $("#bOrderSearchInput").value;
  renderBOrders();
}

$("#bOrderSearchButton").addEventListener("click", applyBOrderSearch);
$("#bOrderSearchInput").addEventListener("keydown", (event) => {
  if (event.key === "Enter") applyBOrderSearch();
});
$("#bOrderSearchResetButton").addEventListener("click", () => {
  bOrderQuery = "";
  $("#bOrderSearchInput").value = "";
  renderBOrders();
});

function reviewCopyText(review) {
  return `标题：${review.title || ""}\n内容：${review.content || ""}`;
}

function reviewUsedText(review) {
  if (!review?.used) return "未使用";
  const staffName = review.usedByStaffName || review.usedByStaffUsername || "";
  const timeText = review.usedAt ? new Date(review.usedAt).toLocaleString("zh-CN") : "";
  return [
    "已使用",
    staffName ? `操作人：${staffName}` : "",
    timeText
  ].filter(Boolean).join(" · ");
}

function openBOrderReviews(order) {
  activeBOrderReviewsOrderId = order.id || "";
  activeBOrderReviews = Array.isArray(order.reviews) ? order.reviews : [];
  const canMarkUsed = canUseBOrderReviews();
  $("#bOrderReviewsTitle").textContent = `评论内容 · ${order.id}`;
  $("#bOrderReviewsCount").textContent = `${activeBOrderReviews.length} 条评论`;
  $("#bOrderReviewsList").innerHTML = activeBOrderReviews.map((review, index) => `
    <article class="b-order-review-item${canMarkUsed && review.used ? " used" : ""}">
      <div>
        <strong>${index + 1}. ${escapeHtml(review.title || "无标题")}</strong>
        ${canMarkUsed ? `<span class="review-used-status">${escapeHtml(reviewUsedText(review))}</span>` : ""}
        <p>${escapeHtml(review.content || "")}</p>
      </div>
      <div class="review-item-actions">
        <button class="button ghost" type="button" data-copy-review-index="${index}">复制</button>
        ${canMarkUsed ? `<button class="button ${review.used ? "ghost" : "primary"}" type="button" data-review-used-index="${index}" data-review-used="${review.used ? "0" : "1"}">${review.used ? "取消使用" : "已使用"}</button>` : ""}
      </div>
    </article>
  `).join("") || "<p class=\"empty-inline\">暂无评论内容。</p>";
  openModal("bOrderReviewsModal");
}

function codeCopyText(item) {
  return typeof item === "string" ? item : item?.code || "";
}

function openBOrderGiftCodes(order) {
  activeBOrderGiftCodeOrderId = order.id || "";
  activeBOrderGiftCodes = Array.isArray(order.giftCodes) ? order.giftCodes : [];
  const maxCodeCount = Number(order.quantity || 0);
  const reachedLimit = maxCodeCount > 0 && activeBOrderGiftCodes.length >= maxCodeCount;
  const canManageCodes = canManageBOrderGiftCodes();
  $("#bOrderGiftCodesTitle").textContent = `邀请码 · ${order.id}`;
  $("#bOrderGiftCodesCount").textContent = `${activeBOrderGiftCodes.length}/${maxCodeCount || activeBOrderGiftCodes.length} 个邀请码`;
  $("#addBOrderGiftCodeButton").hidden = !canManageCodes;
  $("#addBOrderGiftCodeButton").disabled = Boolean(canManageCodes && reachedLimit);
  $("#addBOrderGiftCodeButton").textContent = reachedLimit ? "已达订单数量" : "新增邀请码";
  $("#bOrderGiftCodesList").innerHTML = activeBOrderGiftCodes.map((item, index) => {
    const code = codeCopyText(item);
    const used = Boolean(item?.used);
    const dispatcherName = item?.dispatcherStaffName || item?.createdByStaffName || "";
    return `
      <article class="b-order-review-item">
        <div>
          <strong>${index + 1}. ${escapeHtml(code)}</strong>
          <p>${used ? "已使用" : "未使用"}${item?.usedAt ? ` · ${escapeHtml(new Date(item.usedAt).toLocaleString("zh-CN"))}` : ""}${dispatcherName ? ` · 放单员：${escapeHtml(dispatcherName)}` : ""}</p>
        </div>
        <div class="gift-code-actions">
          <button class="button ghost" type="button" data-copy-gift-code-index="${index}">复制</button>
          ${canManageCodes ? `<button class="button danger" type="button" data-delete-gift-code="${escapeHtml(code)}">删除</button>` : ""}
        </div>
      </article>
    `;
  }).join("") || "<p class=\"empty-inline\">暂无邀请码。</p>";
  openModal("bOrderGiftCodesModal");
}

function replaceBOrder(order) {
  if (!order?.id) return;
  const index = bOrders.findIndex((item) => item.id === order.id);
  if (index === -1) bOrders.unshift(order);
  else bOrders.splice(index, 1, order);
  renderBOrders();
}

$("#bOrderTableBody").addEventListener("click", async (event) => {
  const imageButton = event.target.closest("[data-b-order-image]");
  if (imageButton) {
    const order = bOrders.find((item) => item.id === imageButton.dataset.bOrderImage);
    if (!order?.image) return;
    openImagePreview(order.image, "B 品订单主图", `订单号：${order.id}`);
    return;
  }
  const reviewButton = event.target.closest("[data-b-order-reviews]");
  if (reviewButton && !reviewButton.disabled) {
    const order = bOrders.find((item) => item.id === reviewButton.dataset.bOrderReviews);
    if (order) openBOrderReviews(order);
    return;
  }
  const createGiftOrderButton = event.target.closest("[data-create-gift-order-msku]");
  if (createGiftOrderButton && !createGiftOrderButton.disabled) {
    if (!canManageBOrderGiftCodes()) return showToast("只有最高管理员或放单员可以创建赠品订单");
    const orderId = createGiftOrderButton.dataset.createGiftOrderMsku;
    const select = $(`[data-b-order-gift-msku-select="${CSS.escape(orderId)}"]`);
    const msku = String(select?.value || "").trim();
    if (!msku) return showToast("请先选择 MSKU");
    createGiftOrderButton.disabled = true;
    createGiftOrderButton.textContent = "创建中...";
    try {
      await requestJson(`/api/b-orders/${encodeURIComponent(orderId)}/gift-orders`, {
        method: "POST",
        body: JSON.stringify({ msku })
      });
      await Promise.all([loadBOrders(), loadOrders()]);
      showToast(`赠品订单已创建：${msku}`);
    } catch (error) {
      showToast(error.message || "赠品订单创建失败");
    } finally {
      createGiftOrderButton.disabled = false;
      createGiftOrderButton.textContent = "确定";
    }
    return;
  }
  const giftCodeButton = event.target.closest("[data-b-order-gift-codes]");
  if (giftCodeButton && !giftCodeButton.disabled) {
    const order = bOrders.find((item) => item.id === giftCodeButton.dataset.bOrderGiftCodes);
    if (order) openBOrderGiftCodes(order);
    return;
  }
  const actionButton = event.target.closest("[data-b-order-action]");
  if (actionButton) {
    if (!currentStaff?.isAdmin) return showToast("只有管理员可以操作订单");
    const order = bOrders.find((item) => item.id === actionButton.dataset.id);
    if (actionButton.dataset.bOrderAction === "edit" && order) {
      $("#bOrderEditId").value = order.id;
      $("#bOrderNumber").value = order.id;
      $("#bOrderAsin").value = order.asin || "";
      $("#bOrderCompany").value = order.companyName || "";
      $("#bOrderQuantity").value = order.quantity || 1;
      $("#bOrderMskuText").value = bOrderMskus(order);
      openModal("bOrderEditorModal");
      return;
    }
    if (actionButton.dataset.bOrderAction === "delete") {
      if (!confirm("确定删除这条 B 品订单吗？关联的未领取赠品链接也会失效。")) return;
      try {
        await requestJson(`/api/b-orders/${encodeURIComponent(order.id)}`, {
          method: "DELETE"
        });
        await loadBOrders();
        showToast("B 品订单已删除");
      } catch (error) {
        showToast(error.message);
      }
      return;
    }
  }
  const button = event.target.closest("[data-b-order-gift-image]");
  if (!button || button.disabled) return;

  const order = bOrders.find((item) => item.id === button.dataset.bOrderGiftImage);

  if (!order) {
    showToast("B品订单不存在");
    return;
  }

  button.disabled = true;
  button.textContent = "生成中...";

  try {
    const data = await requestJson(`/api/b-orders/${encodeURIComponent(order.id)}/gift-image-products`);
    await generateGiftImageFromProducts(data.products || [], data.order || { orderId: order.id, asin: order.asin });
  } catch (error) {
    showToast(error.message || "赠品图片生成失败");
  } finally {
    button.disabled = false;
    button.textContent = "生成图片";
  }
});

$("#bOrderReviewsList").addEventListener("click", async (event) => {
  const copyButton = event.target.closest("[data-copy-review-index]");
  if (copyButton) {
    const review = activeBOrderReviews[Number(copyButton.dataset.copyReviewIndex)];
    if (!review) return;
    await copyText(reviewCopyText(review));
    showToast("评论已复制");
    return;
  }
  const usedButton = event.target.closest("[data-review-used-index]");
  if (!usedButton) return;
  if (!canUseBOrderReviews()) return showToast("只有放单员可以标记评论");
  const reviewIndex = Number(usedButton.dataset.reviewUsedIndex);
  const used = usedButton.dataset.reviewUsed === "1";
  usedButton.disabled = true;
  try {
    const data = await requestJson(`/api/b-orders/${encodeURIComponent(activeBOrderReviewsOrderId)}/reviews/${reviewIndex}`, {
      method: "POST",
      body: JSON.stringify({ used })
    });
    replaceBOrder(data.order);
    openBOrderReviews(data.order);
    showToast(used ? "已标记使用" : "已取消使用");
  } catch (error) {
    showToast(error.message || "保存失败");
    usedButton.disabled = false;
  }
});

$("#copyAllBOrderReviewsButton").addEventListener("click", async () => {
  if (!activeBOrderReviews.length) return showToast("暂无评论可复制");
  await copyText(activeBOrderReviews.map(reviewCopyText).join("\n\n"));
  showToast("全部评论已复制");
});

$("#bOrderGiftCodesList").addEventListener("click", async (event) => {
  const copyButton = event.target.closest("[data-copy-gift-code-index]");
  if (copyButton) {
    const code = codeCopyText(activeBOrderGiftCodes[Number(copyButton.dataset.copyGiftCodeIndex)]);
    if (!code) return;
    await copyText(code);
    showToast("邀请码已复制");
    return;
  }
  const deleteButton = event.target.closest("[data-delete-gift-code]");
  if (!deleteButton) return;
  if (!canManageBOrderGiftCodes()) return showToast("只有最高管理员或放单员可以删除邀请码");
  const code = deleteButton.dataset.deleteGiftCode;
  const item = activeBOrderGiftCodes.find((entry) => codeCopyText(entry) === code);
  const message = item?.used
    ? "这个邀请码已经被使用。删除后，对应的赠品订单也会一起删除，确定继续吗？"
    : "确定删除这个邀请码吗？";
  if (!confirm(message)) return;
  deleteButton.disabled = true;
  deleteButton.textContent = "删除中...";
  try {
    const data = await requestJson(`/api/b-orders/${encodeURIComponent(activeBOrderGiftCodeOrderId)}/gift-codes/${encodeURIComponent(code)}`, {
      method: "DELETE"
    });
    replaceBOrder(data.order);
    openBOrderGiftCodes(data.order);
    await loadOrders();
    showToast(data.deletedGiftOrders?.length ? "邀请码和对应赠品订单已删除" : "邀请码已删除");
  } catch (error) {
    showToast(error.message);
  } finally {
    deleteButton.disabled = false;
    deleteButton.textContent = "删除";
  }
});

$("#addBOrderGiftCodeButton").addEventListener("click", async (event) => {
  if (!canManageBOrderGiftCodes()) return showToast("只有最高管理员或放单员可以新增邀请码");
  if (!activeBOrderGiftCodeOrderId) return showToast("请先打开 B品订单邀请码");
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = "新增中...";
  try {
    const data = await requestJson(`/api/b-orders/${encodeURIComponent(activeBOrderGiftCodeOrderId)}/gift-codes`, {
      method: "POST",
      body: JSON.stringify({})
    });
    replaceBOrder(data.order);
    openBOrderGiftCodes(data.order);
    showToast("邀请码已新增");
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "新增邀请码";
  }
});

$("#copyAllBOrderGiftCodesButton").addEventListener("click", async () => {
  const codes = activeBOrderGiftCodes.map(codeCopyText).filter(Boolean);
  if (!codes.length) return showToast("暂无邀请码可复制");
  await copyText(codes.join("\n"));
  showToast("全部邀请码已复制");
});

$("#bOrderEditorForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentStaff?.isAdmin) return showToast("只有管理员可以修改订单");
  try {
    await requestJson(`/api/b-orders/${encodeURIComponent($("#bOrderEditId").value)}`, {
      method: "POST",
	    body: JSON.stringify({
	      asin: $("#bOrderAsin").value,
	      companyName: $("#bOrderCompany").value,
	      quantity: Number($("#bOrderQuantity").value),
	      mskuText: $("#bOrderMskuText").value
	    })
    });
    closeModals();
    await loadBOrders();
    showToast("B 品订单已修改");
  } catch (error) {
    showToast(error.message);
  }
});

async function loadDiskProducts() {
  try {
    const data = await requestJson("/api/products");
    if (!Array.isArray(data.products)) throw new Error("商品数据格式错误");
    products = data.products;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
    render();
  } catch (error) {
    render();
    $("#selectionCount").textContent = `读取失败：${error.message}`;
    showToast(`商品读取失败：${error.message}`);
  }
}

async function collectBySku(sku) {
  const data = await requestJson("/api/collect", {
    method: "POST",
    body: JSON.stringify({ sku })
  });
  return data.product;
}

function parseSkuList(value) {
  return [...new Set(
    value.split(/[\s,，;；]+/)
      .map((sku) => sku.trim().replace(/[^A-Za-z0-9_-]/g, ""))
      .filter(Boolean)
  )];
}

function renderBatchStatus(batch) {
  currentBatch = batch || null;
  if (!batch?.items?.length) {
    $("#batchStatus").hidden = true;
    $("#batchForm").hidden = false;
    return;
  }

  const counts = batch.items.reduce((result, item) => {
    result[item.status] = (result[item.status] || 0) + 1;
    return result;
  }, {});
  const done = (counts.success || 0) + (counts.failed || 0);
  const stateLabels = {
    ready: "等待扩展开始",
    running: "正在批量采集",
    paused: "任务已暂停",
    stopped: "任务已停止",
    completed: "任务已完成"
  };
  const current = batch.items.find((item) => item.status === "processing");

  $("#batchForm").hidden = true;
  $("#batchStatus").hidden = false;
  $("#batchStatusText").textContent = stateLabels[batch.status] || "等待开始";
  $("#batchStateBadge").textContent = batch.status === "running" ? "运行中" : stateLabels[batch.status];
  $("#batchProgressText").textContent = `${done} / ${batch.items.length}`;
  $("#batchProgressBar").style.width = `${batch.items.length ? done / batch.items.length * 100 : 0}%`;
  $("#batchPendingCount").textContent = (counts.pending || 0) + (counts.processing || 0);
  $("#batchSuccessCount").textContent = counts.success || 0;
  $("#batchFailedCount").textContent = counts.failed || 0;
  $("#batchCurrent").textContent = current
    ? `正在处理 SKU：${current.sku}${current.message ? ` · ${current.message}` : ""}`
    : batch.status === "ready"
      ? "请打开 Chrome 扩展，点击“开始批量采集”"
      : batch.status === "stopped"
        ? "任务已停止。点击“继续任务”，再从 Chrome 扩展重新开始"
      : "";
  $("#batchRetryButton").disabled = !(counts.failed > 0);
  $("#batchResumeButton").hidden = !["stopped", "paused"].includes(batch.status);
  $("#batchStopButton").hidden = ["stopped", "completed"].includes(batch.status);
}

async function loadBatchStatus() {
  try {
    const data = await requestJson("/api/batch");
    currentBatch = data.batch || null;
    if (batchEditing) return;
    renderBatchStatus(data.batch);
    if (data.batch?.status === "completed") await loadDiskProducts();
  } catch {}
}

function startBatchPolling() {
  clearInterval(batchPollTimer);
  loadBatchStatus();
  batchPollTimer = setInterval(loadBatchStatus, 2000);
}

function showNewBatchForm() {
  batchEditing = true;
  clearInterval(batchPollTimer);
  $("#batchStatus").hidden = true;
  $("#batchForm").hidden = false;
  $("#batchSkuInput").value = "";
  $("#batchSkuCount").textContent = "0 / 50";
  $("#batchSkuCount").style.color = "";
}

async function openBatchModal() {
  openModal("batchModal");
  clearInterval(batchPollTimer);
  try {
    const data = await requestJson("/api/batch");
    currentBatch = data.batch || null;
    const dismissedId = localStorage.getItem(DISMISSED_BATCH_KEY);
    if (!currentBatch?.items?.length ||
        currentBatch.status === "completed" && dismissedId === currentBatch.id) {
      showNewBatchForm();
      return;
    }
    batchEditing = false;
    renderBatchStatus(currentBatch);
    startBatchPolling();
  } catch (error) {
    showToast(error.message);
  }
}

function closeBatchModal() {
  if ($("#batchModal").hidden) return;
  clearInterval(batchPollTimer);
  if (currentBatch?.status === "completed" && currentBatch.id) {
    localStorage.setItem(DISMISSED_BATCH_KEY, currentBatch.id);
  }
  batchEditing = false;
}

$("#batchSkuInput").addEventListener("input", (event) => {
  const count = parseSkuList(event.target.value).length;
  $("#batchSkuCount").textContent = `${count} / 50`;
  $("#batchSkuCount").style.color = count > 50 ? "#d34848" : "";
});

$("#batchForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const skus = parseSkuList($("#batchSkuInput").value);
  if (!skus.length) return showToast("请至少输入一个 SKU");
  if (skus.length > 50) return showToast("单批最多 50 个 SKU");
  const minDelay = Number($("#batchMinDelay").value);
  const maxDelay = Number($("#batchMaxDelay").value);
  if (maxDelay < minDelay) return showToast("最长间隔不能小于最短间隔");

  try {
    const data = await requestJson("/api/batch", {
      method: "POST",
      body: JSON.stringify({ skus, minDelay, maxDelay })
    });
    localStorage.removeItem(DISMISSED_BATCH_KEY);
    batchEditing = false;
    renderBatchStatus(data.batch);
    startBatchPolling();
    showToast("任务已创建，请到 Chrome 扩展中开始");
  } catch (error) {
    showToast(error.message);
  }
});

$("#batchStopButton").addEventListener("click", async () => {
  try {
    const data = await requestJson("/api/batch/action", {
      method: "POST",
      body: JSON.stringify({ action: "stop" })
    });
    renderBatchStatus(data.batch);
  } catch (error) {
    showToast(error.message);
  }
});

$("#batchResumeButton").addEventListener("click", async () => {
  try {
    const data = await requestJson("/api/batch/action", {
      method: "POST",
      body: JSON.stringify({ action: "resume" })
    });
    renderBatchStatus(data.batch);
    startBatchPolling();
    showToast("任务已恢复，请在 Chrome 扩展中点击“开始批量采集”");
  } catch (error) {
    showToast(error.message);
  }
});

$("#batchRetryButton").addEventListener("click", async () => {
  try {
    const data = await requestJson("/api/batch/action", {
      method: "POST",
      body: JSON.stringify({ action: "retry-failed" })
    });
    renderBatchStatus(data.batch);
    showToast("失败项目已放回队列");
  } catch (error) {
    showToast(error.message);
  }
});

$("#batchNewButton").addEventListener("click", () => {
  showNewBatchForm();
  $("#batchSkuInput").focus();
});

$("#collectorForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const sku = $("#skuInput").value.trim();
  const existing = products.find((product) => product.sku.toLowerCase() === sku.toLowerCase());
  if (existing) {
    closeModals();
    openEditor(existing);
    showToast("该 SKU 已存在，已打开编辑器");
    return;
  }

  const button = $("#collectButton");
  button.disabled = true;
  button.textContent = "采集中，请留意 Chrome 验证...";
  try {
    const product = await collectBySku(sku);
    if (product.duplicateSkipped) {
      closeModals();
      openEditor(product);
      showToast(product.duplicateMessage || "该 SKU 已存在，已跳过保存");
      return;
    }
    products = [product, ...products.filter((item) => item.sku !== product.sku)];
    saveProducts();
    $("#collectorForm").reset();
    openEditor(product);
    const stats = product.imageStats || {};
    const attempted = Number(stats.attempted || stats.candidates || product.images?.length || 0);
    const success = Number(stats.success ?? product.images?.length ?? 0);
    const rate = attempted ? Math.round(success / attempted * 1000) / 10 : 0;
    showToast(`采集完成：图片 ${success}/${attempted}，成功率 ${rate}%`);
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "采集并编辑 →";
  }
});

$("#editorForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = $("#editId").value;
  const existing = getProduct(id);
  const now = new Date().toISOString();
  const product = {
    id: id || (crypto.randomUUID ? crypto.randomUUID() : `product-${Date.now()}`),
    sku: $("#editSku").value.trim(),
    title: $("#titleInput").value.trim(),
    category: $("#categoryInput").value.trim(),
    price: Number($("#priceInput").value || 0),
    image: $("#imageInput").value.trim(),
    images: [...new Set([
      $("#imageInput").value.trim(),
      ...editingImages
    ].filter(Boolean))].slice(0, 6),
    description: $("#descriptionInput").value.trim(),
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };

  const duplicate = products.find((item) => item.sku.toLowerCase() === product.sku.toLowerCase() && item.id !== product.id);
  if (duplicate) {
    showToast("此 SKU 已存在，请换一个 SKU");
    return;
  }

  try {
    const data = await requestJson("/api/products", {
      method: "POST",
      body: JSON.stringify(product)
    });
    products = existing
      ? products.map((item) => item.id === product.id ? data.product : item)
      : [data.product, ...products];
    saveProducts();
    closeModals();
    showToast(existing ? "商品资料已写入本地文件" : "商品已保存到本地文件");
  } catch (error) {
    showToast(error.message);
  }
});

$("#deleteButton").addEventListener("click", async () => {
  const id = $("#editId").value;
  if (!id || !confirm("确定删除这件商品吗？此操作无法撤销。")) return;
  const product = getProduct(id);
  try {
    await requestJson(`/api/products/${encodeURIComponent(product.sku)}`, { method: "DELETE" });
    products = products.filter((item) => item.id !== id);
    saveProducts();
    closeModals();
    showToast("本地商品文件已删除");
  } catch (error) {
    showToast(error.message);
  }
});

$("#imageInput").addEventListener("input", (event) => updateImagePreview(event.target.value.trim()));
function applyProductFilters() {
  const nextQuery = $("#searchInput").value;
  const minValue = $("#productMinPrice").value;
  const maxValue = $("#productMaxPrice").value;
  const nextMinPrice = minValue === "" ? null : Number(minValue);
  const nextMaxPrice = maxValue === "" ? null : Number(maxValue);
  if (nextMinPrice !== null && nextMaxPrice !== null && nextMinPrice > nextMaxPrice) {
    showToast("最低价不能高于最高价");
    return;
  }
  activeQuery = nextQuery;
  productMinPrice = nextMinPrice;
  productMaxPrice = nextMaxPrice;
  render();
}

$("#skuSearchButton").addEventListener("click", applyProductFilters);
$("#resetSearchButton").addEventListener("click", () => {
  $("#searchInput").value = "";
  $("#productMinPrice").value = "";
  $("#productMaxPrice").value = "";
  activeQuery = "";
  productMinPrice = null;
  productMaxPrice = null;
  render();
});

$$("#searchInput, #productMinPrice, #productMaxPrice").forEach((input) => {
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      applyProductFilters();
    }
  });
});

$("#selectAllProducts").addEventListener("change", (event) => {
  const visible = filteredProducts();
  const availableSlots = Math.max(0, MAX_GIFT_IMAGE_PRODUCTS - selectedProductIds.size);
  visible.forEach((product) => {
    if (event.target.checked) {
      if (selectedProductIds.has(product.id) || selectedProductIds.size < MAX_GIFT_IMAGE_PRODUCTS) {
        selectedProductIds.add(product.id);
      }
    }
    else selectedProductIds.delete(product.id);
  });
  if (event.target.checked && visible.length > availableSlots) {
    showToast(`一次最多选择 ${MAX_GIFT_IMAGE_PRODUCTS} 个商品`);
  }
  render();
});

$("#productTableBody").addEventListener("change", (event) => {
  if (!event.target.classList.contains("row-select")) return;
  const row = event.target.closest("tr");
  if (event.target.checked) {
    if (selectedProductIds.size >= MAX_GIFT_IMAGE_PRODUCTS) {
      event.target.checked = false;
      showToast(`一次最多选择 ${MAX_GIFT_IMAGE_PRODUCTS} 个商品`);
      return;
    }
    selectedProductIds.add(row.dataset.id);
  }
  else selectedProductIds.delete(row.dataset.id);
  render();
});

$("#productTableBody").addEventListener("click", async (event) => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  const row = event.target.closest("tr");
  if (!action || !row) return;
  const product = getProduct(row.dataset.id);
  if (action === "detail") showDetail(product);
  if (action === "edit") openEditor(product);
  if (action === "delete-one") await deleteProducts([product]);
  if (action === "toggle-stock") await toggleProductStock(product, event.target.closest("[data-action]"));
});

async function toggleProductStock(product, button) {
  if (!currentStaff?.isAdmin) return showToast("只有管理员可以修改库存状态");
  const nextStatus = String(product.stockStatus || "有货") === "缺货" ? "有货" : "缺货";
  const message = nextStatus === "缺货"
    ? "确定标记为缺货吗？客户端产品列表将不再显示这个产品。"
    : "确定恢复有货吗？客户端产品列表会重新显示这个产品。";
  if (!confirm(message)) return;
  const originalText = button?.textContent || "";
  if (button) {
    button.disabled = true;
    button.textContent = "保存中";
  }
  try {
    const data = await requestJson(`/api/products/${encodeURIComponent(product.sku)}/stock`, {
      method: "POST",
      body: JSON.stringify({ stockStatus: nextStatus })
    });
    products = products.map((item) => item.id === product.id ? data.product : item);
    saveProducts();
    showToast(nextStatus === "缺货" ? "已标记缺货，客户端不再显示" : "已恢复有货");
  } catch (error) {
    showToast(error.message || "库存状态保存失败");
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }
  }
}

$("#detailContent").addEventListener("click", (event) => {
  const thumbnail = event.target.closest("[data-detail-image]");
  if (thumbnail) {
    const mainImage = $("#detailContent .detail-image img");
    if (mainImage) mainImage.src = thumbnail.dataset.detailImage;
    $("#detailContent").querySelectorAll(".detail-thumbnail")
      .forEach((item) => item.classList.toggle("active", item === thumbnail));
    return;
  }
  const button = event.target.closest("[data-detail-action='edit']");
  if (button) openEditor(getProduct(button.dataset.id));
});

$("#modifySelectedButton").addEventListener("click", () => {
  const list = selectedProducts();
  if (list.length !== 1) return showToast("请选择 1 个商品进行修改");
  openEditor(list[0]);
});

async function deleteProducts(list) {
  if (!list.length) return showToast("请先选择商品");
  if (!confirm(`确定删除选中的 ${list.length} 件商品吗？`)) return;
  try {
    for (const product of list) {
      await requestJson(`/api/products/${encodeURIComponent(product.sku)}`, { method: "DELETE" });
      selectedProductIds.delete(product.id);
    }
    products = products.filter((product) => !list.some((item) => item.id === product.id));
    saveProducts();
    showToast("商品已删除");
  } catch (error) {
    showToast(error.message);
  }
}

$("#deleteSelectedButton").addEventListener("click", () => deleteProducts(selectedProducts()));

$("#shareGiftButton").addEventListener("click", async () => {
  const list = selectedProducts();
  if (!list.length) return showToast("请先勾选要分享的赠品");
  if (list.length > MAX_GIFT_IMAGE_PRODUCTS) return showToast(`一次最多生成 ${MAX_GIFT_IMAGE_PRODUCTS} 个商品的图片`);
  try {
    await generateGiftImageFromProducts(list, {});
  } catch (error) {
    showToast(error.message);
  }
});

$("#copyGiftImageButton").addEventListener("click", async () => {
  if (!activeGiftImageBlob) return showToast("暂无可复制的赠品图片");
  try {
    await copyGiftImageBlob(activeGiftImageBlob);
    showToast("赠品图片已复制");
  } catch (error) {
    showToast(error.message || "复制失败，请下载图片");
  }
});

$("#downloadGiftImageButton").addEventListener("click", () => {
  if (!activeGiftImageBlob) return showToast("暂无可下载的赠品图片");
  const link = document.createElement("a");
  link.href = activeGiftImageUrl;
  link.download = `gift-products-${Date.now()}.png`;
  link.click();
});

document.addEventListener("click", (event) => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "open-collector") {
    openModal("collectorModal");
    setTimeout(() => $("#skuInput").focus(), 50);
  }
  if (action === "open-batch") {
    openBatchModal();
  }
  if (action === "close-modal") {
    closeBatchModal();
    closeModals();
  }
  if (event.target.classList.contains("modal-backdrop")) {
    closeBatchModal();
    closeModals();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeBatchModal();
    closeModals();
  }
});

function csvCell(value) {
  const text = String(value ?? "").replace(/\r?\n/g, "\n");
  return `"${text.replaceAll('"', '""')}"`;
}

function downloadCsv(filename, fields, rows) {
  const content = [
    fields.map((field) => csvCell(field.label)).join(","),
    ...rows.map((row) => fields.map((field) => csvCell(field.value(row))).join(","))
  ].join("\n");
  const blob = new Blob([`\uFEFF${content}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function exportConfig(type) {
  if (type === "bOrders") {
    return {
      title: "导出 B品订单",
      intro: "按当前 B品订单搜索结果导出。",
      fields: B_ORDER_EXPORT_FIELDS,
      rows: filteredBOrders(),
      filename: "B品订单"
    };
  }
  if (type === "financeCustomers") {
    return {
      title: "导出客户余额",
      intro: "导出当前财务管理里的客户余额，方便对账。",
      fields: FINANCE_CUSTOMER_EXPORT_FIELDS,
      rows: financeCustomers,
      filename: "客户余额"
    };
  }
  if (type === "financeTransactions") {
    return {
      title: "导出财务流水",
      intro: "导出当前筛选后的充值和扣款流水，方便对账。",
      fields: FINANCE_TRANSACTION_EXPORT_FIELDS,
      rows: filteredFinanceTransactions(),
      filename: "财务流水"
    };
  }
  return {
    title: "导出赠品订单",
    intro: "按当前赠品订单搜索结果导出。",
    fields: GIFT_ORDER_EXPORT_FIELDS,
    rows: filteredGiftOrders(),
    filename: "赠品订单"
  };
}

function openExportOrdersModal(type) {
  const config = exportConfig(type);
  $("#exportOrdersType").value = type;
  $("#exportOrdersTitle").textContent = config.title;
  $("#exportOrdersIntro").textContent = `${config.intro} 当前 ${config.rows.length} 条。`;
  $("#exportFieldGrid").innerHTML = config.fields.map((field) => `
    <label class="export-field-option">
      <input type="checkbox" value="${escapeHtml(field.key)}" checked />
      <span>${escapeHtml(field.label)}</span>
    </label>
  `).join("");
  openModal("exportOrdersModal");
}

function confirmExportOrders() {
  const type = $("#exportOrdersType").value;
  const config = exportConfig(type);
  const selected = new Set(Array.from($$("#exportFieldGrid input:checked")).map((input) => input.value));
  const fields = config.fields.filter((field) => selected.has(field.key));
  if (!fields.length) return showToast("请至少选择一个导出字段");
  downloadCsv(config.filename, fields, config.rows);
  closeModals();
  showToast(`${config.title}已导出`);
}

$("#exportButton").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(products, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `沃选库商品数据-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("商品数据已导出");
});

$("#exportGiftOrdersButton").addEventListener("click", () => openExportOrdersModal("giftOrders"));
$("#exportBOrdersButton").addEventListener("click", () => openExportOrdersModal("bOrders"));
$("#exportFinanceCustomersButton").addEventListener("click", () => {
  if (!canManageFinanceMoney()) return showToast("只有最高管理员或财务可以导出财务数据");
  openExportOrdersModal("financeCustomers");
});
$("#exportFinanceTransactionsButton").addEventListener("click", () => {
  if (!canManageFinanceMoney()) return showToast("只有最高管理员或财务可以导出财务数据");
  openExportOrdersModal("financeTransactions");
});
$("#refreshAuditLogsButton").addEventListener("click", async () => {
  try {
    await loadAuditLogs();
    showToast("操作日志已刷新");
  } catch (error) {
    showToast(error.message);
  }
});
$("#confirmExportOrdersButton").addEventListener("click", confirmExportOrders);

async function loadInvitations() {
  const [data, collector] = await Promise.all([
    requestJson("/api/invitations"),
    requestJson("/api/collector-settings")
  ]);
  $("#collectorKeyDisplay").value = collector.collectorKey;
  renderInvitationRows("#invitationList", data.invitations || []);
}

$("#copyCollectorKeyButton").addEventListener("click", async () => {
  try {
    await copyText($("#collectorKeyDisplay").value);
    showToast("采集密钥已复制");
  } catch {
    showToast("复制失败，请手动复制");
  }
});

$("#regenerateCollectorKeyButton").addEventListener("click", async () => {
  if (!confirm("重新生成后，所有使用旧密钥的采集器会立即停止同步，确定继续吗？")) return;
  try {
    const data = await requestJson("/api/collector-settings/regenerate", {
      method: "POST",
      body: "{}"
    });
    $("#collectorKeyDisplay").value = data.collectorKey;
    showToast("采集密钥已重新生成");
  } catch (error) {
    showToast(error.message);
  }
});

async function loadCustomers() {
  const [data, usersData] = await Promise.all([
    requestJson("/api/customers"),
    requestJson("/api/users")
  ]);
  const serviceUsers = (usersData.users || []).filter((user) => user.role === "service");
  $("#customerManagementList").innerHTML = (data.customers || []).map((customer) => `
    <div class="customer-management-row" data-customer-id="${escapeHtml(customer.id)}">
      <div class="customer-card-header">
        <span class="customer-avatar">${escapeHtml(customer.username.slice(0, 1).toUpperCase())}</span>
        <div class="customer-details">
          <strong>${escapeHtml(customer.username)}</strong>
          <span>${escapeHtml(customer.companyName)}</span>
          <small>${escapeHtml(customer.phone)}</small>
        </div>
      </div>
      <div class="customer-password-row">
        <input class="customer-new-password" type="password" minlength="6" placeholder="输入新密码（至少6位）" />
        <button class="button ghost" data-customer-action="password" type="button">修改密码</button>
      </div>
      <div class="customer-password-row">
        <select class="customer-service-staff">
          <option value="">未分配客服</option>
          ${serviceUsers.map((user) => `
            <option value="${escapeHtml(user.id)}" ${customer.serviceStaffId === user.id ? "selected" : ""}>
              ${escapeHtml(user.employeeName)} · ${escapeHtml(user.username)}
            </option>
          `).join("")}
        </select>
        <button class="button ghost" data-customer-action="assign-service" type="button">分配客服</button>
      </div>
      <div class="customer-card-footer">
        <small>注册时间：${new Date(customer.createdAt).toLocaleDateString("zh-CN")}</small>
        <small>归属客服：${escapeHtml(customer.serviceStaffName || "未分配")}</small>
        <button class="customer-delete-button" data-customer-action="delete" type="button">删除用户</button>
      </div>
    </div>
  `).join("") || "<p>暂无客户账号</p>";
  refreshCustomSelects($("#customerManagementList"));
}

function financeTypeLabel(type) {
  if (type === "recharge") return "充值";
  if (type === "gift-debit") return "赠品扣款";
  return type || "-";
}

function auditActionLabel(action) {
  const labels = {
    "auth.staff_login": "后台登录",
    "staff.create": "新增用户",
    "staff.update": "修改用户",
    "staff.delete": "删除用户",
    "customer.assign_service": "分配客服",
    "finance.recharge": "积分充值",
    "invitation.create": "生成邀请码",
    "customer.register": "客户注册",
    "gift_order.update": "修改赠品订单",
    "gift_order.batch_complete": "批量处理赠品",
    "gift_order.delete": "删除赠品订单",
    "b_order.update": "修改B品订单",
    "b_order.delete": "删除B品订单"
  };
  return labels[action] || action || "-";
}

function renderAuditLogs() {
  $("#auditLogBody").innerHTML = auditLogs.map((log) => `
    <tr>
      <td>${log.createdAt ? new Date(log.createdAt).toLocaleString("zh-CN") : "-"}</td>
      <td><span class="audit-action-pill">${escapeHtml(auditActionLabel(log.action))}</span></td>
      <td>${escapeHtml(log.operatorName || "-")}<br><small>${escapeHtml(log.operatorRole || "-")}</small></td>
      <td>${escapeHtml(log.targetType || "-")}<br><small>${escapeHtml(log.targetId || "-")}</small></td>
      <td class="audit-summary">${escapeHtml(log.summary || "-")}</td>
      <td>${escapeHtml(log.ip || "-")}</td>
    </tr>
  `).join("") || "<tr><td colspan=\"6\">暂无操作日志。</td></tr>";
}

async function loadAuditLogs() {
  const data = await requestJson("/api/audit-logs");
  auditLogs = Array.isArray(data.logs) ? data.logs : [];
  renderAuditLogs();
}

function financeRelatedOrderText(transaction) {
  if (transaction.relatedOrderText) return transaction.relatedOrderText;
  if (transaction.type !== "gift-debit") return transaction.giftOrderRecordId || transaction.bOrderId || "-";
  return [
    transaction.bOrderId ? `B品订单：${transaction.bOrderId}` : "",
    transaction.asin ? `ASIN：${transaction.asin}` : "",
    transaction.msku ? `MSKU：${transaction.msku}` : ""
  ].filter(Boolean).join("\n") || "-";
}

function financeRelatedOrderHtml(transaction) {
  return financeRelatedOrderText(transaction)
    .split("\n")
    .map((line) => `<span>${escapeHtml(line)}</span>`)
    .join("");
}

function financeProofHtml(transaction) {
  if (!transaction.proofImage) return "-";
  return `
    <a class="finance-proof-link" href="${escapeHtml(transaction.proofImage)}" target="_blank" rel="noopener">
      查看凭证
    </a>
  `;
}

function validateFinanceProofFile(file) {
  if (!file) return "";
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("转账截图不能超过 5MB");
  }
  if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) {
    throw new Error("转账截图只支持 PNG、JPG、WEBP、GIF");
  }
  return file.name;
}

function readFinanceProofFile(file) {
  if (!file) return Promise.resolve("");
  validateFinanceProofFile(file);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("转账截图读取失败，请重新选择"));
    reader.readAsDataURL(file);
  });
}

function transactionDateValue(transaction) {
  const date = transaction.createdAt ? new Date(transaction.createdAt) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function financeKeywordText(transaction) {
  return [
    transaction.id,
    transaction.companyName,
    transaction.customerUsername,
    transaction.bOrderId,
    transaction.giftOrderRecordId,
    transaction.asin,
    transaction.msku,
    transaction.operatorName,
    transaction.remark,
    financeRelatedOrderText(transaction)
  ].filter(Boolean).join(" ").toLowerCase();
}

function filteredFinanceTransactions() {
  const { customerId, type, start, end, keyword } = financeTransactionFilters;
  const query = keyword.trim().toLowerCase();
  const startDate = start ? new Date(`${start}T00:00:00`) : null;
  const endDate = end ? new Date(`${end}T23:59:59.999`) : null;
  return financeTransactions.filter((transaction) => {
    if (customerId && transaction.customerId !== customerId) return false;
    if (type && transaction.type !== type) return false;
    const createdAt = transactionDateValue(transaction);
    if (startDate && (!createdAt || createdAt < startDate)) return false;
    if (endDate && (!createdAt || createdAt > endDate)) return false;
    if (query && !financeKeywordText(transaction).includes(query)) return false;
    return true;
  });
}

function renderFinanceReconcileSummary(rows) {
  const recharge = rows
    .filter((transaction) => Number(transaction.amount || 0) > 0)
    .reduce((total, transaction) => total + Number(transaction.amount || 0), 0);
  const debit = rows
    .filter((transaction) => Number(transaction.amount || 0) < 0)
    .reduce((total, transaction) => total + Math.abs(Number(transaction.amount || 0)), 0);
  const net = recharge - debit;
  setText("#financeSummaryCount", rows.length);
  setText("#financeSummaryRecharge", recharge.toFixed(2));
  setText("#financeSummaryDebit", debit.toFixed(2));
  setText("#financeSummaryNet", net.toFixed(2));
  const netElement = $("#financeSummaryNet");
  if (netElement) {
    netElement.classList.toggle("finance-positive", net >= 0);
    netElement.classList.toggle("finance-negative", net < 0);
  }
}

function renderFinanceTransactions() {
  const rows = filteredFinanceTransactions();
  renderFinanceReconcileSummary(rows);
  $("#financeTransactionBody").innerHTML = rows.map((transaction) => `
    <tr>
      <td>${transaction.createdAt ? new Date(transaction.createdAt).toLocaleString("zh-CN") : "-"}</td>
      <td>${financeTypeLabel(transaction.type)}</td>
      <td>${escapeHtml(transaction.companyName || "-")}</td>
      <td class="${Number(transaction.amount || 0) < 0 ? "finance-negative" : "finance-positive"}">
        ${Number(transaction.amount || 0).toFixed(2)}
      </td>
      <td>${Number(transaction.beforeBalance || 0).toFixed(2)}</td>
      <td>${Number(transaction.afterBalance || 0).toFixed(2)}</td>
      <td class="finance-related-order">${financeRelatedOrderHtml(transaction)}</td>
      <td>${financeProofHtml(transaction)}</td>
      <td>${escapeHtml(transaction.operatorName || "-")}</td>
      <td>${escapeHtml(transaction.remark || "-")}</td>
    </tr>
  `).join("") || "<tr><td colspan=\"10\">暂无符合条件的财务流水。</td></tr>";
}

async function loadFinance() {
  const data = await requestJson("/api/finance");
  const customers = data.customers || [];
  financeCustomers = customers;
  financeTransactions = data.transactions || [];
  $("#financeRechargeCustomer").innerHTML = customers.map((customer) => `
    <option value="${escapeHtml(customer.id)}">
      ${escapeHtml(customer.companyName)} · ${escapeHtml(customer.username)}
    </option>
  `).join("") || "<option value=\"\">暂无客户</option>";
  $("#financeFilterCustomer").innerHTML = `
    <option value="">全部客户</option>
    ${customers.map((customer) => `
      <option value="${escapeHtml(customer.id)}">
        ${escapeHtml(customer.companyName)} · ${escapeHtml(customer.username)}
      </option>
    `).join("")}
  `;

  $("#financeCustomerBody").innerHTML = customers.map((customer) => `
    <tr>
      <td>${escapeHtml(customer.companyName)}</td>
      <td>${escapeHtml(customer.username)}</td>
      <td><strong>${Number(customer.balance || 0).toFixed(2)}</strong></td>
      <td>${Number(customer.totalRecharge || 0).toFixed(2)}</td>
      <td>${Number(customer.totalDebit || 0).toFixed(2)}</td>
      <td>${customer.updatedAt ? new Date(customer.updatedAt).toLocaleString("zh-CN") : "-"}</td>
    </tr>
  `).join("") || "<tr><td colspan=\"6\">暂无客户余额。</td></tr>";

  $("#financeFilterCustomer").value = financeTransactionFilters.customerId;
  $("#financeFilterType").value = financeTransactionFilters.type;
  $("#financeFilterStart").value = financeTransactionFilters.start;
  $("#financeFilterEnd").value = financeTransactionFilters.end;
  $("#financeFilterKeyword").value = financeTransactionFilters.keyword;
  refreshCustomSelects($("#financeModule"));
  renderFinanceTransactions();
}

$("#financeRechargeButton").addEventListener("click", async () => {
  if (!canManageFinanceMoney()) return showToast("只有最高管理员或财务可以充值");
  const customerId = $("#financeRechargeCustomer").value;
  const amount = $("#financeRechargeAmount").value;
  const remark = $("#financeRechargeRemark").value.trim();
  if (!customerId) return showToast("请选择客户");
  if (!remark) return showToast("充值备注不能为空");
  if (!confirm(`确定充值 ${Number(amount || 0).toFixed(2)} 积分吗？`)) return;
  try {
    const proofFile = $("#financeRechargeProofInput").files[0];
    const proofImageData = proofFile ? await readFinanceProofFile(proofFile) : financeRechargeProofData;
    await requestJson("/api/finance/recharge", {
      method: "POST",
      body: JSON.stringify({ customerId, amount, remark, proofImageData })
    });
    $("#financeRechargeAmount").value = "";
    $("#financeRechargeRemark").value = "";
    $("#financeRechargeProofInput").value = "";
    financeRechargeProofData = "";
    financeRechargeProofName = "";
    $("#financeRechargeProofPreview").textContent = "未上传转账截图";
    await loadFinance();
    showToast("充值成功");
  } catch (error) {
    showToast(error.message);
  }
});

$("#financeRechargeProofInput").addEventListener("change", (event) => {
  const file = event.target.files[0];
  financeRechargeProofData = "";
  financeRechargeProofName = "";
  $("#financeRechargeProofPreview").textContent = "未上传转账截图";
  if (!file) return;
  try {
    financeRechargeProofName = validateFinanceProofFile(file);
  } catch (error) {
    event.target.value = "";
    showToast(error.message);
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    financeRechargeProofData = String(reader.result || "");
    $("#financeRechargeProofPreview").textContent = `已选择：${financeRechargeProofName}`;
  };
  reader.onerror = () => {
    event.target.value = "";
    financeRechargeProofData = "";
    financeRechargeProofName = "";
    $("#financeRechargeProofPreview").textContent = "转账截图读取失败，请重新选择";
  };
  reader.readAsDataURL(file);
});

$("#financeFilterApplyButton").addEventListener("click", () => {
  financeTransactionFilters = {
    customerId: $("#financeFilterCustomer").value,
    type: $("#financeFilterType").value,
    start: $("#financeFilterStart").value,
    end: $("#financeFilterEnd").value,
    keyword: $("#financeFilterKeyword").value.trim()
  };
  renderFinanceTransactions();
});

$("#financeFilterResetButton").addEventListener("click", () => {
  financeTransactionFilters = { customerId: "", type: "", start: "", end: "", keyword: "" };
  $("#financeFilterCustomer").value = "";
  $("#financeFilterType").value = "";
  $("#financeFilterStart").value = "";
  $("#financeFilterEnd").value = "";
  $("#financeFilterKeyword").value = "";
  refreshCustomSelects($("#financeModule"));
  renderFinanceTransactions();
});

$("#financeFilterKeyword").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    $("#financeFilterApplyButton").click();
  }
});

function roleLabel(role) {
  if (role === "superadmin") return "最高管理员";
  if (role === "admin") return "管理员";
  if (role === "service") return "客服";
  if (role === "dispatcher") return "放单员";
  if (role === "finance") return "财务";
  return "用户";
}

function setNewStaffStatus(message, type = "") {
  const status = $("#newStaffStatus");
  status.textContent = message || "";
  status.className = `account-inline-status ${type}`.trim();
}

function validateNewStaffInput() {
  const username = $("#newStaffUsername").value.trim();
  const password = $("#newStaffPassword").value;
  const employeeName = $("#newStaffEmployeeName").value.trim();
  if (!/^[\p{L}\p{N}_]{2,30}$/u.test(username)) {
    throw new Error("用户名需为 2–30 位中文、字母、数字或下划线");
  }
  if (password.length < 6) throw new Error("密码至少需要 6 位");
  if (!employeeName) throw new Error("员工姓名不能为空");
  return {
    username,
    password,
    employeeName,
    role: $("#newStaffRole").value
  };
}

async function loadStaffUsers() {
  const data = await requestJson("/api/users");
  $("#staffManagementList").innerHTML = (data.users || []).map((user) => `
    <div class="staff-management-row" data-staff-id="${escapeHtml(user.id)}">
      <div class="customer-card-header">
        <span class="customer-avatar">${escapeHtml(user.employeeName.slice(0, 1))}</span>
        <div class="customer-details">
          <strong>${escapeHtml(user.employeeName)}</strong>
          <span>${escapeHtml(user.username)}</span>
          <small>${roleLabel(user.role)}${user.disabled ? " · 已停用" : ""}</small>
        </div>
      </div>
      ${user.isSuperAdmin ? `
        <div class="superadmin-lock">最高权限账号 admin 无法删除或由其他管理员修改</div>
      ` : user.isFinance ? `
        <div class="superadmin-lock">
          ${currentStaff?.isSuperAdmin ? "固定财务账号：只有最高管理员可以修改密码或停用账号" : "固定财务账号：只有最高管理员可以修改密码或停用账号"}
        </div>
        ${currentStaff?.isSuperAdmin ? `
          <div class="staff-edit-grid finance-staff-grid">
            <input class="staff-password" type="password" placeholder="财务新密码（不修改留空）" />
          </div>
          <div class="customer-card-footer">
            <small>状态：${user.disabled ? "已停用" : "正常"} · 创建时间：${new Date(user.createdAt).toLocaleDateString("zh-CN")}</small>
            <div>
              <button class="button ghost" data-staff-action="finance-password" type="button">修改密码</button>
              <button
                class="${user.disabled ? "button ghost" : "customer-delete-button"}"
                data-staff-action="finance-toggle"
                data-disabled="${user.disabled ? "true" : "false"}"
                type="button"
              >${user.disabled ? "启用财务账号" : "停用财务账号"}</button>
            </div>
          </div>
        ` : ""}
      ` : `
        <div class="staff-edit-grid">
          <input class="staff-username" value="${escapeHtml(user.username)}" placeholder="用户名" />
          <input class="staff-employee-name" value="${escapeHtml(user.employeeName)}" placeholder="员工姓名" />
          <select class="staff-role">
            <option value="user" ${user.role === "user" ? "selected" : ""}>用户</option>
            <option value="service" ${user.role === "service" ? "selected" : ""}>客服</option>
            <option value="dispatcher" ${user.role === "dispatcher" ? "selected" : ""}>放单员</option>
            <option value="admin" ${user.role === "admin" ? "selected" : ""}>管理员</option>
          </select>
          <input class="staff-password" type="password" placeholder="新密码（不修改留空）" />
        </div>
        <div class="customer-card-footer">
          <small>创建时间：${new Date(user.createdAt).toLocaleDateString("zh-CN")}</small>
          <div>
            <button class="button ghost" data-staff-action="save" type="button">保存修改</button>
            <button class="customer-delete-button" data-staff-action="delete" type="button">删除用户</button>
          </div>
        </div>
      `}
    </div>
  `).join("") || "<p>暂无后台用户</p>";
  refreshCustomSelects($("#staffManagementList"));
}

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Fall through for browsers that block clipboard access.
    }
  }
  const input = document.createElement("textarea");
  input.value = value;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  input.select();
  document.execCommand("copy");
  input.remove();
}

$("#invitationList").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy-code]");
  if (!button || button.disabled) return;
  try {
    await copyText(button.dataset.copyCode);
    showToast("邀请码已复制");
  } catch {
    showToast("复制失败，请手动复制");
  }
});

$("#dashboardInvitationList").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy-code]");
  if (!button || button.disabled) return;
  try {
    await copyText(button.dataset.copyCode);
    showToast("邀请码已复制");
  } catch {
    showToast("复制失败，请手动复制");
  }
});

$("#dashboardCustomerBalances").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy-balance-reminder]");
  if (!button) return;
  const customer = (dashboardFinance.customers || []).find((item) => item.id === button.dataset.copyBalanceReminder);
  if (!customer) return showToast("未找到客户余额信息");
  try {
    await copyText(dashboardRechargeReminderText(customer));
    showToast("充值提醒已复制");
  } catch {
    showToast("复制失败，请手动复制");
  }
});

$("#dashboardGenerateInvitationButton").addEventListener("click", async () => {
  try {
    const data = await requestJson("/api/invitations", { method: "POST", body: "{}" });
    $("#dashboardInvitationResult").innerHTML = `
      <div class="new-invitation-result">
        <div><span>新邀请码</span><strong>${escapeHtml(data.invitation.code)}</strong></div>
        <button class="copy-code-button" data-copy-dashboard-new-code="${escapeHtml(data.invitation.code)}" type="button">复制邀请码</button>
      </div>
    `;
    await loadServiceInvitations();
  } catch (error) {
    showToast(error.message);
  }
});

$("#dashboardInvitationResult").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy-dashboard-new-code]");
  if (!button) return;
  try {
    await copyText(button.dataset.copyDashboardNewCode);
    showToast("邀请码已复制");
  } catch {
    showToast("复制失败，请手动复制");
  }
});

async function startAdminApp() {
  try {
    const data = await requestJson("/api/auth/admin/me");
    const roleError = entryRoleError(data.user);
    if (roleError) throw new Error(roleError);
    currentStaff = data.user;
    document.body.classList.toggle("staff-service", Boolean(currentStaff.isService));
    document.body.classList.toggle("staff-dispatcher", Boolean(currentStaff.isDispatcher));
    document.body.classList.toggle("staff-finance", Boolean(currentStaff.isFinance));
    document.body.classList.toggle("staff-admin", Boolean(currentStaff.isAdmin));
    $("#adminUserName").textContent = `${data.user.employeeName} · ${data.user.username}`;
    $("#adminLoginScreen").hidden = true;
    $("#adminApp").hidden = false;
    $$("[data-admin-only]").forEach((element) => { element.hidden = !currentStaff.isAdmin; });
    $$("[data-superadmin-only]").forEach((element) => {
      element.hidden = !currentStaff.isSuperAdmin;
    });
    $$("[data-finance-access]").forEach((element) => {
      element.hidden = !(currentStaff.isAdmin || currentStaff.isFinance);
    });
    $$("[data-recharge-access], [data-finance-export-access]").forEach((element) => {
      element.hidden = !canManageFinanceMoney();
    });
    $$("[data-hide-for-service]").forEach((element) => {
      element.hidden = Boolean(currentStaff.isService);
    });
    $$("[data-hide-for-dispatcher]").forEach((element) => {
      element.hidden = Boolean(currentStaff.isDispatcher);
    });
    $$("[data-hide-for-finance]").forEach((element) => {
      element.hidden = Boolean(currentStaff.isFinance);
    });
    $$("[data-service-only]").forEach((element) => {
      element.hidden = !(currentStaff.isService || currentStaff.isDispatcher);
    });
    if (currentStaff.isService || currentStaff.isDispatcher || currentStaff.isFinance) {
      products = [];
      render();
    } else {
      await Promise.all([loadDiskProducts(), loadBatchStatus()]);
    }
    refreshCustomSelects($("#adminApp"));
    switchModule(savedAdminModule());
  } catch (error) {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    if (error?.message) $("#adminLoginMessage").textContent = error.message;
    $("#adminLoginScreen").hidden = false;
    $("#adminApp").hidden = true;
  }
}

$("#adminLoginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#adminLoginMessage").textContent = "";
  try {
    const data = await requestJson("/api/auth/admin/login", {
      method: "POST",
      body: JSON.stringify({
        username: $("#adminUsername").value,
        password: $("#adminPassword").value
      })
    });
    const roleError = entryRoleError(data.user);
    if (roleError) throw new Error(roleError);
    localStorage.setItem(ADMIN_TOKEN_KEY, data.token);
    await startAdminApp();
  } catch (error) {
    $("#adminLoginMessage").textContent = error.message;
  }
});

$("#adminLogoutButton").addEventListener("click", () => {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  localStorage.removeItem(ADMIN_ACTIVE_MODULE_KEY);
  document.body.classList.remove("staff-service", "staff-dispatcher", "staff-finance", "staff-admin");
  location.reload();
});

function prepareSelfAccountPage() {
  const passwordOnly = Boolean(currentStaff?.isService || currentStaff?.isDispatcher);
  $("#selfUsername").value = currentStaff.username;
  $("#selfEmployeeName").value = currentStaff.employeeName;
  $("#selfPassword").value = "";
  $("#selfUsername").disabled = currentStaff.isSuperAdmin || passwordOnly;
  $("#selfEmployeeName").disabled = passwordOnly;
  $$("[data-self-profile-field]").forEach((element) => {
    element.hidden = false;
  });
  $("#selfAccountTitle").textContent = "我的账号";
  $("#selfAccountHint").textContent = passwordOnly
    ? "用户名和姓名仅展示，只能修改当前账号密码。保存后需要重新登录。"
    : `当前权限：${roleLabel(currentStaff.role)}。保存后需要重新登录。`;
  $("#saveSelfProfileButton").textContent = passwordOnly ? "保存新密码" : "保存修改";
}

$("#openAccountCenter").addEventListener("click", () => {
  switchModule("selfAccount");
});

$("#saveSelfProfileButton").addEventListener("click", async () => {
  const password = $("#selfPassword").value;
  const passwordOnly = Boolean(currentStaff?.isService || currentStaff?.isDispatcher);
  if (passwordOnly && !password) return showToast("请输入新密码");
  if (password && password.length < 6) return showToast("新密码至少需要 6 位");
  try {
    await requestJson("/api/auth/admin/profile", {
      method: "POST",
      body: JSON.stringify(passwordOnly
        ? { password }
        : {
            username: $("#selfUsername").value,
            employeeName: $("#selfEmployeeName").value,
            password
          })
    });
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    alert("账号信息已保存，请重新登录。");
    location.reload();
  } catch (error) {
    showToast(error.message);
  }
});

$("#addStaffUserButton").addEventListener("click", async () => {
  const button = $("#addStaffUserButton");
  try {
    setNewStaffStatus("");
    const payload = validateNewStaffInput();
    button.disabled = true;
    button.textContent = "正在添加...";
    await requestJson("/api/users", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    $("#newStaffUsername").value = "";
    $("#newStaffPassword").value = "";
    $("#newStaffEmployeeName").value = "";
    await loadStaffUsers();
    setNewStaffStatus("用户已添加", "success");
    showToast("用户已添加");
  } catch (error) {
    setNewStaffStatus(error.message, "error");
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = "添加用户";
  }
});

$("#staffManagementList").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-staff-action]");
  const row = button?.closest("[data-staff-id]");
  if (!button || !row) return;
  try {
    if (button.dataset.staffAction === "save") {
      const data = await requestJson(`/api/users/${encodeURIComponent(row.dataset.staffId)}`, {
        method: "POST",
        body: JSON.stringify({
          username: row.querySelector(".staff-username").value,
          employeeName: row.querySelector(".staff-employee-name").value,
          role: row.querySelector(".staff-role").value,
          password: row.querySelector(".staff-password").value
        })
      });
      await loadStaffUsers();
      showToast(`用户资料已保存，当前权限：${roleLabel(data.user.role)}`);
    }
    if (button.dataset.staffAction === "finance-password") {
      const password = row.querySelector(".staff-password").value;
      if (password.length < 6) return showToast("财务新密码至少需要 6 位");
      await requestJson(`/api/users/${encodeURIComponent(row.dataset.staffId)}`, {
        method: "POST",
        body: JSON.stringify({ password })
      });
      await loadStaffUsers();
      showToast("财务账号密码已修改");
    }
    if (button.dataset.staffAction === "finance-toggle") {
      const disabled = button.dataset.disabled !== "true";
      if (!confirm(disabled ? "确定停用财务账号吗？停用后该账号会立即无法登录。" : "确定启用财务账号吗？")) return;
      await requestJson(`/api/users/${encodeURIComponent(row.dataset.staffId)}`, {
        method: "POST",
        body: JSON.stringify({ disabled })
      });
      await loadStaffUsers();
      showToast(disabled ? "财务账号已停用" : "财务账号已启用");
    }
    if (button.dataset.staffAction === "delete") {
      const name = row.querySelector(".customer-details strong").textContent;
      if (!confirm(`确定删除后台用户“${name}”吗？`)) return;
      await requestJson(`/api/users/${encodeURIComponent(row.dataset.staffId)}`, {
        method: "DELETE"
      });
      await loadStaffUsers();
      showToast("用户已删除");
    }
  } catch (error) {
    showToast(error.message);
  }
});

$("#customerManagementList").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-customer-action]");
  const row = button?.closest("[data-customer-id]");
  if (!button || !row) return;
  const id = row.dataset.customerId;
  const username = row.querySelector(".customer-details strong").textContent;

  try {
    if (button.dataset.customerAction === "password") {
      const password = row.querySelector(".customer-new-password").value;
      if (password.length < 6) return showToast("客户新密码至少需要 6 位");
      await requestJson(`/api/customers/${encodeURIComponent(id)}/password`, {
        method: "POST",
        body: JSON.stringify({ password })
      });
      row.querySelector(".customer-new-password").value = "";
      showToast(`${username} 的密码已修改`);
    }
    if (button.dataset.customerAction === "assign-service") {
      const serviceStaffId = row.querySelector(".customer-service-staff").value;
      await requestJson(`/api/customers/${encodeURIComponent(id)}/assignee`, {
        method: "POST",
        body: JSON.stringify({ serviceStaffId })
      });
      await loadCustomers();
      showToast(`${username} 的归属客服已更新`);
    }
    if (button.dataset.customerAction === "delete") {
      if (!confirm(`确定删除客户账号“${username}”吗？历史订单会保留。`)) return;
      await requestJson(`/api/customers/${encodeURIComponent(id)}`, { method: "DELETE" });
      await loadCustomers();
      showToast("客户账号已删除");
    }
  } catch (error) {
    showToast(error.message);
  }
});

$("#generateInvitationButton").addEventListener("click", async () => {
  try {
    const data = await requestJson("/api/invitations", { method: "POST", body: "{}" });
    $("#invitationResult").innerHTML = `
      <div class="new-invitation-result">
        <div><span>新邀请码</span><strong>${escapeHtml(data.invitation.code)}</strong></div>
        <button class="copy-code-button" data-copy-new-code="${escapeHtml(data.invitation.code)}" type="button">复制邀请码</button>
      </div>
    `;
    await loadInvitations();
  } catch (error) {
    showToast(error.message);
  }
});

$("#invitationResult").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy-new-code]");
  if (!button) return;
  try {
    await copyText(button.dataset.copyNewCode);
    showToast("邀请码已复制");
  } catch {
    showToast("复制失败，请手动复制");
  }
});

$("#generateAdminCredentials").addEventListener("click", async () => {
  if (!confirm("生成后旧管理员账号会立即失效，确定继续吗？")) return;
  try {
    const data = await requestJson("/api/auth/admin/regenerate", { method: "POST", body: "{}" });
    $("#adminCredentialsResult").innerHTML = `
      用户名：<strong>${escapeHtml(data.credentials.username)}</strong><br>
      密码：<strong>${escapeHtml(data.credentials.password)}</strong>
    `;
    localStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch (error) {
    showToast(error.message);
  }
});

applyAdminEntryText();
startAdminApp();
