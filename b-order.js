let products = [];
let query = "";
let minPrice = null;
let maxPrice = null;
let toastTimer;
const selectedProductIds = new Set();
let uploadedImageData = "";
let uploadedImageUrl = "";
let currentCustomer = null;
const CUSTOMER_TOKEN_KEY = "woxuanku-customer-token";
const CUSTOMER_ACTIVE_PAGE_KEY = "woxuanku-customer-active-page";
const MAX_REVIEW_COUNT = 500;
const MAX_ORDER_PRODUCTS = 10;
let currentCustomerOrders = [];
let customerOrderQuery = "";
let customerOrderSearchField = "orderId";
const expandedCustomerOrderGroups = new Set();
let customerFinance = { balance: 0, transactions: [] };

const tableBody = document.querySelector("#productTableBody");
const emptyState = document.querySelector("#emptyState");
const productCount = document.querySelector("#productCount");
const searchInput = document.querySelector("#productSearch");
const toast = document.querySelector("#toast");
const customerOrderTableBody = document.querySelector("#customerOrderTableBody");

document.addEventListener("error", (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement)) return;
  const detail = image.closest(".b-detail-image");
  if (detail) detail.remove();
  else image.hidden = true;
}, true);

function customerToken() {
  return localStorage.getItem(CUSTOMER_TOKEN_KEY) || "";
}

async function authRequest(url, options = {}) {
  const response = await fetch(url, {
    cache: "no-store",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(customerToken() ? { Authorization: `Bearer ${customerToken()}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "请求失败");
  return data;
}

if (location.protocol === "file:") {
  location.replace("http://127.0.0.1:8000/b-order.html");
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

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

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2200);
}

function updateCustomerToolbarBalance() {
  const balance = Number(currentCustomer?.balance ?? customerFinance.balance ?? 0);
  const balanceEl = document.querySelector("#customerToolbarBalance");
  if (balanceEl) balanceEl.textContent = `余额 ${balance.toFixed(2)}`;
}

function customerOrderImage(image, alt) {
  return image
    ? `<img class="b-customer-order-image" src="${escapeHtml(image)}" alt="${escapeHtml(alt)}">`
    : "-";
}

function customerOrderFieldLabel(field) {
  return field === "recipient"
    ? "收货人"
    : field === "shippingAddress"
      ? "收货地址"
      : "联系电话";
}

function validateCustomerOrderField(field, value) {
  const text = String(value || "").trim();
  if (!text) throw new Error(`请输入${customerOrderFieldLabel(field)}`);
  return text;
}

function renderCustomerOrderField(row, field, placeholder) {
  if (!row.recordId) return "-";
  const value = String(row[field] || "");
  return `
    <div
      class="b-customer-inline-field draft"
      data-customer-order-field-wrap
      data-customer-order-id="${escapeHtml(row.recordId)}"
      data-customer-order-field="${escapeHtml(field)}"
      data-original-value="${escapeHtml(value)}"
    >
      ${field === "shippingAddress" ? `
        <textarea
          class="b-customer-inline-input address"
          data-customer-order-field-input
          rows="2"
          placeholder="${escapeHtml(placeholder)}"
        >${escapeHtml(value)}</textarea>
      ` : `
        <input
          class="b-customer-inline-input"
          data-customer-order-field-input
          value="${escapeHtml(value)}"
          placeholder="${escapeHtml(placeholder)}"
          ${field === "phone" ? 'inputmode="tel"' : ""}
        />
      `}
    </div>
  `;
}

function savedCustomerPage() {
  const page = localStorage.getItem(CUSTOMER_ACTIVE_PAGE_KEY) || "products";
  return ["products", "orders", "finance"].includes(page) ? page : "products";
}

function financeTypeLabel(type) {
  if (type === "recharge") return "充值";
  if (type === "gift-debit") return "赠品扣款";
  return type || "-";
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

function renderCustomerFinance() {
  const transactions = customerFinance.transactions || [];
  const debitTotal = transactions
    .filter((item) => Number(item.amount || 0) < 0)
    .reduce((total, item) => total + Math.abs(Number(item.amount || 0)), 0);
  document.querySelector("#customerFinanceBalance").textContent =
    Number(customerFinance.balance || 0).toFixed(2);
  document.querySelector("#customerFinanceDebit").textContent = debitTotal.toFixed(2);
  document.querySelector("#customerFinanceTableBody").innerHTML = transactions.map((item) => {
    const amount = Number(item.amount || 0);
    return `
      <tr>
        <td>${item.createdAt ? new Date(item.createdAt).toLocaleString("zh-CN") : "-"}</td>
        <td><span class="b-finance-type">${financeTypeLabel(item.type)}</span></td>
        <td class="${amount < 0 ? "b-finance-negative" : "b-finance-positive"}">${amount.toFixed(2)}</td>
        <td>${Number(item.beforeBalance || 0).toFixed(2)}</td>
        <td>${Number(item.afterBalance || 0).toFixed(2)}</td>
        <td class="b-finance-related-order">${financeRelatedOrderHtml(item)}</td>
        <td class="b-finance-remark">${escapeHtml(item.remark || "-")}</td>
      </tr>
    `;
  }).join("") || "<tr><td colspan=\"7\">暂无财务流水。</td></tr>";
}

async function loadCustomerFinance() {
  const data = await authRequest("/api/customer/finance");
  customerFinance = {
    balance: Number(data.balance || 0),
    transactions: data.transactions || []
  };
  if (currentCustomer) {
    currentCustomer.balance = customerFinance.balance;
    document.querySelector("#customerCompanyName").textContent =
      `${currentCustomer.companyName} · ${currentCustomer.username} · 余额 ${customerFinance.balance.toFixed(2)}`;
  }
  renderCustomerFinance();
  updateCustomerToolbarBalance();
}

async function loadCustomerOrders() {
  const empty = document.querySelector("#customerOrdersEmpty");
  try {
    const data = await authRequest("/api/customer/orders");
    currentCustomerOrders = data.orders || [];
    renderCustomerOrders();
    empty.hidden = currentCustomerOrders.length > 0;
  } catch (error) {
    currentCustomerOrders = [];
    document.querySelector("#customerOrderBalance").textContent =
      Number(currentCustomer?.balance || customerFinance.balance || 0).toFixed(2);
    document.querySelector("#customerOrderTotalCount").textContent = "0";
    document.querySelector("#customerOrderPendingCount").textContent = "0";
    customerOrderTableBody.innerHTML = "";
    empty.hidden = false;
    empty.textContent = `订单读取失败：${error.message}`;
  }
}

function filteredCustomerOrders() {
  const keyword = customerOrderQuery.trim().toLowerCase();
  if (!keyword) return currentCustomerOrders;
  return currentCustomerOrders.filter((row) =>
    String(row[customerOrderSearchField] || "").toLowerCase().includes(keyword)
  );
}

function groupCustomerOrders(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = String(row.asin || row.orderId || "未分组");
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        asin: row.asin || "-",
        orderId: row.orderId || "-",
        image: row.orderImage || "",
        rows: []
      });
    }
    groups.get(key).rows.push(row);
  }
  return [...groups.values()];
}

function isCustomerOrderCompleted(row) {
  return Boolean(
    String(row.orderId || "").trim() &&
    row.status === "completed" &&
    String(row.amazonOrderNumber || "").trim() &&
    String(row.trackingNumber || "").trim()
  );
}

function isCustomerOrderPending(row) {
  return Boolean(
    String(row.orderId || "").trim() &&
    (
      row.status !== "completed" ||
      !String(row.amazonOrderNumber || "").trim() ||
      !String(row.trackingNumber || "").trim()
    )
  );
}

function renderCustomerOrders() {
  const empty = document.querySelector("#customerOrdersEmpty");
  const rows = filteredCustomerOrders();
  const groups = groupCustomerOrders(rows);
  const orderRows = rows.filter((row) => String(row.orderId || "").trim());
  document.querySelector("#customerOrderBalance").textContent =
    Number(currentCustomer?.balance || customerFinance.balance || 0).toFixed(2);
  document.querySelector("#customerOrderTotalCount").textContent = String(orderRows.length);
  document.querySelector("#customerOrderPendingCount").textContent = String(
    orderRows.filter((row) => isCustomerOrderPending(row)).length
  );
  empty.hidden = groups.length > 0;
  empty.textContent = customerOrderQuery ? "没有匹配的订单。" : "暂无订单。";
  customerOrderTableBody.innerHTML = groups.map((group) => {
    const pendingCount = group.rows.filter((row) => isCustomerOrderPending(row)).length;
    const claimedCount = group.rows.filter((row) => row.hasGiftData).length;
    const expanded = expandedCustomerOrderGroups.has(group.key);
    return `
      <tr class="b-order-group-row">
        <td colspan="14">
          <button class="b-order-group-toggle" type="button" data-order-group-toggle="${escapeHtml(group.key)}">
            <span class="b-order-group-arrow">${expanded ? "▾" : "▸"}</span>
            ${customerOrderImage(group.image, "B 品订单主图")}
            <span class="b-order-group-main">
              <strong>ASIN：${escapeHtml(group.asin)}</strong>
              <small>订单号：${escapeHtml(group.orderId)}</small>
            </span>
            <span class="b-order-group-metric">共 ${group.rows.length} 单</span>
            <span class="b-order-group-metric">已关联 ${claimedCount} 单</span>
            <span class="b-order-group-metric ${pendingCount > 0 ? "pending" : "completed"}">未完成 ${pendingCount} 单</span>
          </button>
        </td>
      </tr>
      <tr class="b-order-group-detail-row" ${expanded ? "" : "hidden"}>
        <td colspan="14" class="b-order-group-detail-cell">
          <table class="b-customer-order-detail-table">
            <thead>
              <tr>
                <th>订单号</th>
                <th>亚马逊订单号</th>
                <th>商品图片</th>
                <th>MSKU</th>
                <th>价格</th>
                <th>物流单号</th>
                <th>渠道</th>
                <th>收货人</th>
                <th>收货地址</th>
                <th>联系电话</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              ${group.rows.map((row) => `
                <tr>
                  <td>${escapeHtml(row.orderId)}</td>
                  <td>${escapeHtml(row.amazonOrderNumber || "-")}</td>
                  <td>${customerOrderImage(row.productImage, "赠品商品图片")}</td>
                  <td class="b-customer-order-msku">${escapeHtml(row.msku || "-")}</td>
                  <td>${row.hasGiftData ? `$${Number(row.price || 0).toFixed(2)}` : "-"}</td>
                  <td>${escapeHtml(row.trackingNumber || "-")}</td>
                  <td>${escapeHtml(row.channel || "-")}</td>
                  <td>${renderCustomerOrderField(row, "recipient", "输入收货人")}</td>
                  <td class="b-customer-order-address">${renderCustomerOrderField(row, "shippingAddress", "输入收货地址")}</td>
                  <td>${renderCustomerOrderField(row, "phone", "输入联系电话")}</td>
                  <td>
                    ${row.hasGiftData ? `
                      <div class="b-order-status-stack">
                        <span class="${isCustomerOrderCompleted(row) ? "completed" : "pending"}">${isCustomerOrderCompleted(row) ? "已完成" : "未完成"}</span>
                        <span class="${row.pointsCharged ? "paid" : "unpaid"}">${row.pointsCharged ? "已扣积分" : "未扣积分"}</span>
                      </div>
                    ` : "-"}
                  </td>
                  <td>
                    ${row.recordId ? `<button class="b-inline-action" type="button" data-customer-order-edit="${escapeHtml(row.recordId)}">修改</button>` : "-"}
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </td>
      </tr>
    `;
  }).join("");
}

function closeCustomerOrderEditModal() {
  document.querySelector("#customerOrderEditModal").hidden = true;
  document.body.style.overflow = "";
}

function openCustomerOrderEditModal(recordId) {
  const order = currentCustomerOrders.find((item) => item.recordId === recordId);
  if (!order) {
    showToast("订单不存在，请先刷新列表");
    return;
  }
  document.querySelector("#customerOrderEditId").value = recordId;
  document.querySelector("#customerOrderEditRecipient").value = order.recipient || "";
  document.querySelector("#customerOrderEditAddress").value = order.shippingAddress || "";
  document.querySelector("#customerOrderEditPhone").value = order.phone || "";
  document.querySelector("#customerOrderEditStatus").textContent = "";
  document.querySelector("#customerOrderEditModal").hidden = false;
  document.body.style.overflow = "hidden";
}

function switchCustomerPage(page) {
  localStorage.setItem(CUSTOMER_ACTIVE_PAGE_KEY, page);
  document.querySelectorAll("[data-customer-page]").forEach((button) => {
    button.classList.toggle("active", button.dataset.customerPage === page);
  });
  document.querySelector("#customerProductsPage").hidden = page !== "products";
  document.querySelector("#customerOrdersPage").hidden = page !== "orders";
  document.querySelector("#customerFinancePage").hidden = page !== "finance";
  if (page === "orders") loadCustomerOrders();
  if (page === "finance") loadCustomerFinance().catch((error) => showToast(error.message));
}

document.querySelectorAll("[data-customer-page]").forEach((button) => {
  button.addEventListener("click", () => switchCustomerPage(button.dataset.customerPage));
});

document.querySelector("#refreshCustomerOrders").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  const originalText = button.textContent;
  button.textContent = "刷新中...";
  try {
    await loadCustomerOrders();
    showToast("订单已刷新");
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
});

document.querySelector("#refreshCustomerFinance").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  const originalText = button.textContent;
  button.textContent = "刷新中...";
  try {
    await loadCustomerFinance();
    showToast("财务已刷新");
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
});

document.querySelector("#customerOrderSearchField").addEventListener("change", (event) => {
  customerOrderSearchField = event.target.value;
});

function applyCustomerOrderSearch() {
  customerOrderQuery = document.querySelector("#customerOrderSearchInput").value;
  renderCustomerOrders();
}

document.querySelector("#customerOrderSearchButton").addEventListener("click", applyCustomerOrderSearch);
document.querySelector("#customerOrderSearchInput").addEventListener("keydown", (event) => {
  if (event.key === "Enter") applyCustomerOrderSearch();
});
document.querySelector("#customerOrderSearchResetButton").addEventListener("click", () => {
  customerOrderQuery = "";
  customerOrderSearchField = "orderId";
  document.querySelector("#customerOrderSearchField").value = "orderId";
  document.querySelector("#customerOrderSearchInput").value = "";
  refreshCustomSelects(document.querySelector(".customer-order-tools") || document);
  renderCustomerOrders();
});

async function saveCustomerOrderInlineField(wrap) {
  const input = wrap.querySelector("[data-customer-order-field-input]");
  const id = wrap.dataset.customerOrderId;
  const field = wrap.dataset.customerOrderField;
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
    value = validateCustomerOrderField(field, rawValue);
  } catch (error) {
    showToast(error.message);
    input.focus();
    return;
  }
  wrap.classList.add("saving");
  input.readOnly = true;
  try {
    await authRequest(`/api/customer/orders/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify({ [field]: value })
    });
    const row = currentCustomerOrders.find((item) => item.recordId === id);
    if (row) row[field] = value;
    wrap.dataset.originalValue = value;
    wrap.classList.remove("editing", "draft");
    wrap.classList.add("locked");
    input.value = value;
    showToast(`${customerOrderFieldLabel(field)}已保存`);
  } catch (error) {
    input.readOnly = false;
    showToast(error.message);
  } finally {
    wrap.classList.remove("saving");
  }
}

customerOrderTableBody.addEventListener("click", (event) => {
  const toggle = event.target.closest("[data-order-group-toggle]");
  if (toggle) {
    const key = toggle.dataset.orderGroupToggle;
    if (expandedCustomerOrderGroups.has(key)) expandedCustomerOrderGroups.delete(key);
    else expandedCustomerOrderGroups.add(key);
    renderCustomerOrders();
    return;
  }
  const button = event.target.closest("[data-customer-order-edit]");
  if (!button) return;
  openCustomerOrderEditModal(button.dataset.customerOrderEdit);
});

customerOrderTableBody.addEventListener("keydown", (event) => {
  const input = event.target.closest("[data-customer-order-field-input]");
  if (!input) return;
  const wrap = input.closest("[data-customer-order-field-wrap]");
  if (event.key === "Enter" && input.tagName !== "TEXTAREA" && !input.readOnly) {
    event.preventDefault();
    input.blur();
  }
  if (event.key === "Escape" && wrap?.classList.contains("editing")) {
    event.preventDefault();
    input.value = wrap.dataset.originalValue || "";
    input.readOnly = Boolean(wrap.dataset.originalValue);
    wrap.classList.remove("editing");
  }
});

customerOrderTableBody.addEventListener("focusout", (event) => {
  const input = event.target.closest("[data-customer-order-field-input]");
  if (!input || input.readOnly) return;
  const wrap = input.closest("[data-customer-order-field-wrap]");
  if (!wrap || wrap.classList.contains("saving")) return;
  setTimeout(async () => {
    if (wrap.contains(document.activeElement)) return;
    await saveCustomerOrderInlineField(wrap);
  }, 0);
});

function productImages(product) {
  return [...new Set([product.image, ...(product.images || [])].filter(Boolean))].slice(0, 6);
}

function render() {
  const keyword = query.trim().toLowerCase();
  const list = products.filter((product) => {
    const price = Number(product.price || 0);
    const matchesKeyword = `${product.title} ${product.msku || ""}`.toLowerCase().includes(keyword);
    const matchesMin = minPrice === null || price >= minPrice;
    const matchesMax = maxPrice === null || price <= maxPrice;
    return matchesKeyword && matchesMin && matchesMax;
  });
  productCount.textContent = keyword || minPrice !== null || maxPrice !== null
    ? `${list.length} / ${products.length} 件产品`
    : `${products.length} 件产品`;
  emptyState.hidden = list.length > 0;
  tableBody.innerHTML = list.map((product) => `
    <tr data-id="${escapeHtml(product.id)}" class="${selectedProductIds.has(product.id) ? "selected" : ""}">
      <td><input class="b-row-select" type="checkbox" value="${escapeHtml(product.id)}" data-product-id="${escapeHtml(product.id)}" ${selectedProductIds.has(product.id) ? "checked" : ""}></td>
      <td>
        ${product.image
          ? `<img class="b-product-image" src="${escapeHtml(product.image)}" alt="${escapeHtml(product.title)}">`
          : "暂无图片"}
      </td>
      <td>
        <button class="b-product-title" type="button" data-product-detail="${escapeHtml(product.id)}">${escapeHtml(product.title || "未命名商品")}</button>
        <div class="b-product-sku">MSKU：${escapeHtml(product.msku || `MD${String(product.sku).slice(-5)}`)}</div>
      </td>
      <td><span class="b-price">$${Number(product.price || 0).toFixed(2)}</span></td>
      <td><span class="b-stock">${escapeHtml(product.stockStatus || "有货")}</span></td>
      <td><span class="b-note">${escapeHtml(product.note || "")}</span></td>
    </tr>
  `).join("");
  document.querySelector("#selectedCount").textContent = `已选择 ${selectedProductIds.size} 件`;
  document.querySelector("#selectAllProducts").checked =
    list.length > 0 && list.every((product) => selectedProductIds.has(product.id));
  updateCustomerToolbarBalance();
  bindProductSelection();
}

function openProductDetail(product) {
  const images = productImages(product);
  document.querySelector("#detailProductTitle").textContent = product.title || "未命名商品";
  document.querySelector("#detailProductMsku").textContent =
    `MSKU：${product.msku || `MD${String(product.sku).slice(-5)}`}`;
  document.querySelector("#detailProductPrice").textContent =
    `$${Number(product.price || 0).toFixed(2)}`;
  document.querySelector("#detailProductDescription").textContent =
    product.description || "暂无商品描述";
  document.querySelector("#detailProductGallery").innerHTML = images.length
    ? images.map((image, index) => `
        <div class="b-detail-image">
          <img src="${escapeHtml(image)}" alt="${index === 0 ? "主图" : `副图 ${index}`}">
          <small>${index === 0 ? "主图" : `副图 ${index}`}</small>
        </div>
      `).join("")
    : "<div class=\"b-detail-no-image\">暂无图片</div>";
  document.querySelector("#productDetailModal").hidden = false;
  document.body.style.overflow = "hidden";
}

function closeProductDetail() {
  document.querySelector("#productDetailModal").hidden = true;
  document.body.style.overflow = "";
}

tableBody.addEventListener("click", (event) => {
  const button = event.target.closest("[data-product-detail]");
  if (!button) return;
  const product = products.find((item) => String(item.id) === button.dataset.productDetail);
  if (product) openProductDetail(product);
});

document.querySelector("#closeProductDetailButton").addEventListener("click", closeProductDetail);
document.querySelector("#productDetailModal").addEventListener("click", (event) => {
  if (event.target.id === "productDetailModal") closeProductDetail();
});

async function loadProducts() {
  try {
    const response = await fetch("/api/products", {
      cache: "no-store",
      headers: { Authorization: `Bearer ${customerToken()}` }
    });
    const data = await response.json();
    if (!response.ok || !Array.isArray(data.products)) throw new Error(data.error || "读取失败");
    products = data.products;
    render();
  } catch (error) {
    products = [];
    render();
    showToast(`产品读取失败：${error.message}`);
  }
}

searchInput.addEventListener("input", (event) => {
  query = event.target.value;
  render();
});

function applyPriceFilter() {
  const minValue = document.querySelector("#minPrice").value;
  const maxValue = document.querySelector("#maxPrice").value;
  minPrice = minValue === "" ? null : Number(minValue);
  maxPrice = maxValue === "" ? null : Number(maxValue);
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    showToast("最低价不能高于最高价");
    return;
  }
  render();
}

document.querySelector("#priceSearchButton").addEventListener("click", applyPriceFilter);

document.querySelector("#resetFiltersButton").addEventListener("click", () => {
  query = "";
  minPrice = null;
  maxPrice = null;
  searchInput.value = "";
  document.querySelector("#minPrice").value = "";
  document.querySelector("#maxPrice").value = "";
  render();
});

document.querySelectorAll("#minPrice, #maxPrice").forEach((input) => {
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") applyPriceFilter();
  });
});

document.querySelector("#refreshProducts").addEventListener("click", async () => {
  await loadProducts();
  showToast("产品列表已同步");
});

function syncSelectionFromDom() {
  selectedProductIds.clear();
  const checked = [...document.querySelectorAll(".b-row-select:checked")];
  if (checked.length > MAX_ORDER_PRODUCTS) {
    checked.slice(MAX_ORDER_PRODUCTS).forEach((checkbox) => {
      checkbox.checked = false;
    });
    showToast(`一次最多选择 ${MAX_ORDER_PRODUCTS} 个产品`);
  }
  document.querySelectorAll(".b-row-select:checked").forEach((checkbox) => {
    selectedProductIds.add(String(checkbox.value || checkbox.dataset.productId));
  });
  document.querySelector("#selectedCount").textContent = `已选择 ${selectedProductIds.size} 件`;
  document.querySelectorAll("#productTableBody tr").forEach((row) => {
    row.classList.toggle("selected", selectedProductIds.has(String(row.dataset.id)));
  });
  updateCustomerToolbarBalance();
}

function bindProductSelection() {
  document.querySelectorAll(".b-row-select").forEach((checkbox) => {
    checkbox.addEventListener("change", syncSelectionFromDom);
  });
  document.querySelectorAll("#productTableBody tr").forEach((row) => {
    row.addEventListener("click", (event) => {
      if (event.target.closest("input, button, a")) return;
      const checkbox = row.querySelector(".b-row-select");
      checkbox.checked = !checkbox.checked;
      syncSelectionFromDom();
    });
  });
}

document.querySelector("#selectAllProducts").addEventListener("change", (event) => {
  const checkboxes = [...document.querySelectorAll(".b-row-select")];
  checkboxes.forEach((checkbox, index) => {
    checkbox.checked = event.target.checked && index < MAX_ORDER_PRODUCTS;
  });
  if (event.target.checked && checkboxes.length > MAX_ORDER_PRODUCTS) {
    showToast(`一次最多选择 ${MAX_ORDER_PRODUCTS} 个产品`);
  }
  syncSelectionFromDom();
});

function selectedProducts() {
  const ids = new Set(
    [...document.querySelectorAll(".b-row-select:checked")]
      .map((checkbox) => String(checkbox.value || checkbox.dataset.productId))
  );
  return products.filter((product) => ids.has(String(product.id)));
}

function setOrderPreview(url) {
  const preview = document.querySelector("#orderImagePreview");
  preview.innerHTML = url
    ? `<img src="${escapeHtml(url)}" alt="订单主图">`
    : "暂无图片";
}

function readOrderImageFile(file, source = "upload") {
  if (!file) return;
  if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) {
    showToast("只能使用 PNG、JPG、WEBP 或 GIF 图片");
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    showToast("图片大小不能超过 5MB");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    uploadedImageData = String(reader.result || "");
    uploadedImageUrl = "";
    document.querySelector("#orderImageUrlInput").value = "";
    document.querySelector("#orderImageFileInput").value = "";
    setOrderPreview(uploadedImageData);
    showOrderStatus(source === "paste" ? "已粘贴图片，可直接下单" : "已上传图片，可直接下单", true);
  };
  reader.readAsDataURL(file);
}

function closeOrderModal() {
  document.querySelector("#orderModal").hidden = true;
  document.body.style.overflow = "";
}

function showOrderStatus(message, success = false) {
  const status = document.querySelector("#orderFormStatus");
  status.textContent = message;
  status.classList.toggle("success", success);
}

function reviewValues() {
  return [...document.querySelectorAll(".b-review-row")].map((row) => ({
    title: row.querySelector(".b-review-title").value,
    content: row.querySelector(".b-review-content").value
  }));
}

function renderReviewRows(count, values = reviewValues()) {
  const safeCount = Math.max(1, Math.min(MAX_REVIEW_COUNT, Number(count) || 1));
  const list = document.querySelector("#reviewList");
  list.innerHTML = Array.from({ length: safeCount }, (_, index) => `
    <div class="b-review-row" data-review-index="${index}">
      <span class="b-review-number">${index + 1}</span>
      <input
        class="b-review-title"
        type="text"
        maxlength="200"
        required
        value="${escapeHtml(values[index]?.title || "")}"
        placeholder="评论标题"
        aria-label="第 ${index + 1} 条评论标题"
      />
      <textarea
        class="b-review-content"
        maxlength="5000"
        rows="2"
        required
        placeholder="评论内容"
        aria-label="第 ${index + 1} 条评论内容"
      >${escapeHtml(values[index]?.content || "")}</textarea>
      <div class="b-review-actions">
        <button type="button" data-review-action="add" aria-label="增加评论">+</button>
        <button type="button" data-review-action="remove" aria-label="删除评论" ${safeCount === 1 ? "disabled" : ""}>−</button>
      </div>
    </div>
  `).join("");
  document.querySelector("#reviewCount").textContent = `${safeCount} 条`;
}

document.querySelector("#openOrderModalButton").addEventListener("click", () => {
  const list = selectedProducts();
  if (!list.length) {
    showToast("请至少选择 1 个产品下单");
    return;
  }
  uploadedImageData = "";
  uploadedImageUrl = "";
  document.querySelector("#orderForm").reset();
  showOrderStatus("");
  document.querySelector("#quantityInput").value = "1";
  renderReviewRows(1, []);
  document.querySelector("#selectedProductPreview").textContent =
    `已选择 ${list.length} 个产品：${list.map((product) => product.msku || "").join("、")}`;
  setOrderPreview("");
  document.querySelector("#orderModal").hidden = false;
  document.body.style.overflow = "hidden";
});

document.querySelector("#closeOrderModalButton").addEventListener("click", closeOrderModal);
document.querySelector("#cancelOrderButton").addEventListener("click", closeOrderModal);

document.querySelector("#reviewList").addEventListener("click", (event) => {
  const button = event.target.closest("[data-review-action]");
  if (!button) return;
  const values = reviewValues();
  const row = button.closest(".b-review-row");
  const index = Number(row.dataset.reviewIndex);
  if (button.dataset.reviewAction === "add") {
    if (values.length >= MAX_REVIEW_COUNT) {
      showOrderStatus(`单次最多生成 ${MAX_REVIEW_COUNT} 条评论`);
      return;
    }
    values.splice(index + 1, 0, { title: "", content: "" });
    renderReviewRows(values.length, values);
    document.querySelectorAll(".b-review-title")[index + 1]?.focus();
    return;
  }
  if (values.length === 1) return;
  values.splice(index, 1);
  renderReviewRows(values.length, values);
});

renderReviewRows(1, []);

document.querySelector("#orderImageFileInput").addEventListener("change", (event) => {
  const file = event.target.files[0];
  readOrderImageFile(file, "upload");
});

function handleOrderImagePaste(event) {
  if (document.querySelector("#orderModal").hidden) return;
  const isInsideOrderModal = event.target.closest("#orderModal");
  if (!isInsideOrderModal) return;
  const file = [...(event.clipboardData?.items || [])]
    .find((item) => item.kind === "file" && item.type.startsWith("image/"))
    ?.getAsFile();
  if (!file) return;
  event.preventDefault();
  readOrderImageFile(file, "paste");
}

document.querySelector("#orderModal").addEventListener("paste", handleOrderImagePaste);
document.querySelector("#orderImagePasteBox").addEventListener("click", (event) => {
  event.currentTarget.focus();
});

document.querySelector("#orderImageUrlInput").addEventListener("input", (event) => {
  const url = event.target.value.trim();
  uploadedImageUrl = url;
  if (url) {
    uploadedImageData = "";
    document.querySelector("#orderImageFileInput").value = "";
  }
  setOrderPreview(url);
});

document.querySelector("#orderForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const list = selectedProducts();
  const asin = document.querySelector("#asinInput").value.trim().toUpperCase();
  const quantity = Number(document.querySelector("#quantityInput").value);
  const reviews = reviewValues().map((review) => ({
    title: review.title.trim(),
    content: review.content.trim()
  }));
  if (!list.length) {
    showOrderStatus("所选产品不存在，请关闭弹窗后重新选择");
    return;
  }
  if (list.length > MAX_ORDER_PRODUCTS) {
    showOrderStatus(`一次最多选择 ${MAX_ORDER_PRODUCTS} 个产品`);
    return;
  }
  if (!/^[A-Z0-9]{5,20}$/.test(asin)) {
    showOrderStatus("请输入 5–20 位字母或数字组成的 ASIN");
    document.querySelector("#asinInput").focus();
    return;
  }
  if (!Number.isInteger(quantity) || quantity < 1) {
    showOrderStatus("下单数量必须是大于 0 的整数");
    document.querySelector("#quantityInput").focus();
    return;
  }
  if (uploadedImageUrl && !/^https?:\/\/\S+$/i.test(uploadedImageUrl)) {
    showOrderStatus("图片链接必须以 http:// 或 https:// 开头");
    document.querySelector("#orderImageUrlInput").focus();
    return;
  }
  const incompleteReviewIndex = reviews.findIndex((review) => !review.title || !review.content);
  if (incompleteReviewIndex !== -1) {
    showOrderStatus(`请填写第 ${incompleteReviewIndex + 1} 条评论的标题和内容`);
    document.querySelectorAll(".b-review-row")[incompleteReviewIndex]
      ?.querySelector(!reviews[incompleteReviewIndex].title ? ".b-review-title" : ".b-review-content")
      ?.focus();
    return;
  }
  const submitButton = document.querySelector("#submitOrderButton");
  submitButton.disabled = true;
  submitButton.textContent = "正在下单...";
  showOrderStatus("正在生成订单，请稍候...", true);
  try {
    const data = await fetch("/api/b-orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${customerToken()}`
      },
      body: JSON.stringify({
        productIds: list.map((product) => product.id),
        asin,
        quantity,
        reviews,
        imageData: uploadedImageData,
        imageUrl: uploadedImageUrl
      })
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 404 || result.error === "接口不存在") {
          throw new Error("本地服务还是旧版本，请重新双击“启动沃选库.command”");
        }
        throw new Error(result.error || "下单失败");
      }
      return result;
    });
    closeOrderModal();
    selectedProductIds.clear();
    render();
    showToast(`下单成功，订单号：${data.order.id}`);
  } catch (error) {
    showOrderStatus(`下单失败：${error.message}`);
    showToast(error.message);
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "确认下单";
  }
});

function switchAuthTab(tab) {
  document.querySelectorAll("[data-auth-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.authTab === tab);
  });
  document.querySelector("#customerLoginForm").hidden = tab !== "login";
  document.querySelector("#customerRegisterForm").hidden = tab !== "register";
  document.querySelector("#customerAuthMessage").textContent = "";
}

document.querySelectorAll("[data-auth-tab]").forEach((button) => {
  button.addEventListener("click", () => switchAuthTab(button.dataset.authTab));
});

async function startCustomerApp() {
  try {
    const data = await authRequest("/api/auth/customer/me");
    currentCustomer = data.user;
    document.querySelector("#customerCompanyName").textContent =
      `${data.user.companyName} · ${data.user.username} · 余额 ${Number(data.user.balance || 0).toFixed(2)}`;
    document.querySelector("#customerAuthScreen").hidden = true;
    document.querySelector("#customerApp").hidden = false;
    refreshCustomSelects(document.querySelector("#customerApp"));
    updateCustomerToolbarBalance();
    await loadProducts();
    switchCustomerPage(savedCustomerPage());
  } catch {
    localStorage.removeItem(CUSTOMER_TOKEN_KEY);
    document.querySelector("#customerAuthScreen").hidden = false;
    document.querySelector("#customerApp").hidden = true;
  }
}

document.querySelector("#customerLoginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const data = await authRequest("/api/auth/customer/login", {
      method: "POST",
      body: JSON.stringify({
        username: document.querySelector("#customerLoginUsername").value,
        password: document.querySelector("#customerLoginPassword").value
      })
    });
    localStorage.setItem(CUSTOMER_TOKEN_KEY, data.token);
    await startCustomerApp();
  } catch (error) {
    document.querySelector("#customerAuthMessage").textContent = error.message;
  }
});

document.querySelector("#customerRegisterForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const data = await authRequest("/api/auth/customer/register", {
      method: "POST",
      body: JSON.stringify({
        username: document.querySelector("#registerUsername").value,
        password: document.querySelector("#registerPassword").value,
        companyName: document.querySelector("#registerCompanyName").value,
        phone: document.querySelector("#registerPhone").value,
        invitationCode: document.querySelector("#registerInvitationCode").value
      })
    });
    localStorage.setItem(CUSTOMER_TOKEN_KEY, data.token);
    await startCustomerApp();
  } catch (error) {
    document.querySelector("#customerAuthMessage").textContent = error.message;
  }
});

document.querySelector("#customerLogoutButton").addEventListener("click", () => {
  localStorage.removeItem(CUSTOMER_TOKEN_KEY);
  localStorage.removeItem(CUSTOMER_ACTIVE_PAGE_KEY);
  location.reload();
});

function closeCustomerProfile() {
  document.querySelector("#customerProfileModal").hidden = true;
  document.body.style.overflow = "";
}

document.querySelector("#openCustomerProfileButton").addEventListener("click", () => {
  document.querySelector("#profileUsername").value = currentCustomer.username;
  document.querySelector("#profileCompanyName").value = currentCustomer.companyName;
  document.querySelector("#profilePhone").value = currentCustomer.phone;
  document.querySelector("#profilePassword").value = "";
  document.querySelector("#profileFormStatus").textContent = "";
  document.querySelector("#customerProfileModal").hidden = false;
  document.body.style.overflow = "hidden";
});

document.querySelector("#closeCustomerProfileButton").addEventListener("click", closeCustomerProfile);
document.querySelector("#cancelCustomerProfileButton").addEventListener("click", closeCustomerProfile);

document.querySelector("#customerProfileForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = document.querySelector("#profilePassword").value;
  if (password && password.length < 6) {
    document.querySelector("#profileFormStatus").textContent = "新密码至少需要 6 位";
    return;
  }
  try {
    await authRequest("/api/auth/customer/profile", {
      method: "POST",
      body: JSON.stringify({
        username: document.querySelector("#profileUsername").value,
        companyName: document.querySelector("#profileCompanyName").value,
        phone: document.querySelector("#profilePhone").value,
        password
      })
    });
    localStorage.removeItem(CUSTOMER_TOKEN_KEY);
    alert("账号信息已保存，请重新登录。");
    location.reload();
  } catch (error) {
    document.querySelector("#profileFormStatus").textContent = error.message;
  }
});

document.querySelector("#closeCustomerOrderEditButton").addEventListener("click", closeCustomerOrderEditModal);
document.querySelector("#cancelCustomerOrderEditButton").addEventListener("click", closeCustomerOrderEditModal);

document.querySelector("#customerOrderEditForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.querySelector("#customerOrderEditStatus");
  status.textContent = "";
  const body = {};
  const recipient = document.querySelector("#customerOrderEditRecipient").value.trim();
  const shippingAddress = document.querySelector("#customerOrderEditAddress").value.trim();
  const phone = document.querySelector("#customerOrderEditPhone").value.trim();
  if (recipient) body.recipient = recipient;
  if (shippingAddress) body.shippingAddress = shippingAddress;
  if (phone) body.phone = phone;
  if (!Object.keys(body).length) {
    status.textContent = "请至少填写一个要修改的字段";
    return;
  }
  try {
    await authRequest(`/api/customer/orders/${encodeURIComponent(document.querySelector("#customerOrderEditId").value)}`, {
      method: "POST",
      body: JSON.stringify(body)
    });
    closeCustomerOrderEditModal();
    await loadCustomerOrders();
    showToast("订单收货信息已更新");
  } catch (error) {
    status.textContent = error.message;
  }
});

startCustomerApp();
