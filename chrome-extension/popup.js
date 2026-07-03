const button = document.querySelector("#collectButton");
const batchButton = document.querySelector("#batchButton");
const saveSettingsButton = document.querySelector("#saveSettingsButton");
const apiRootInput = document.querySelector("#apiRootInput");
const collectorKeyInput = document.querySelector("#collectorKeyInput");
const status = document.querySelector("#status");

function showStatus(message, type = "") {
  status.textContent = message;
  status.className = type;
}

function extractProduct() {
  const walk = (value, products) => {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach((item) => walk(item, products));
      return;
    }
    if (typeof value !== "object") return;
    const type = value["@type"];
    if (type === "Product" || Array.isArray(type) && type.includes("Product")) {
      products.push(value);
    }
    Object.values(value).forEach((item) => walk(item, products));
  };

  const products = [];
  document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
    try {
      walk(JSON.parse(script.textContent), products);
    } catch {}
  });

  const ld = products[0] || {};
  const offers = Array.isArray(ld.offers) ? ld.offers[0] : ld.offers || {};
  const meta = (key) =>
    document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.content || "";
  const text = (...selectors) => {
    for (const selector of selectors) {
      const value = document.querySelector(selector)?.textContent?.trim();
      if (value) return value;
    }
    return "";
  };
  const ldImages = Array.isArray(ld.image) ? ld.image : ld.image ? [ld.image] : [];
  const domImages = [...document.querySelectorAll(
    'img[data-testid="hero-image"], img[data-testid*="media-thumbnail"], [data-testid*="media-thumbnail"] img, img[loading="eager"]'
  )].flatMap((image) => {
    const srcset = String(image.srcset || "").split(",")
      .map((item) => item.trim().split(/\s+/)[0])
      .filter(Boolean);
    return [image.currentSrc, image.src, image.dataset?.src, ...srcset];
  }).filter(Boolean);
  const url = location.href;
  const skuMatch = url.match(/\/ip\/(?:[^/]+\/)?(\d+)(?:[/?]|$)/);
  const priceText = String(
    offers.price ||
    text('[itemprop="price"]', '[data-testid="price-wrap"]', '[data-automation-id="product-price"]')
  );

  return {
    sku: skuMatch?.[1] || ld.sku || "",
    title: ld.name || meta("og:title") || text("h1"),
    price: Number(priceText.replace(/[^0-9.]/g, "")) || 0,
    description: ld.description || meta("description") || meta("og:description") ||
      text('[data-testid="product-description"]', '[data-automation-id="product-description"]'),
    images: [...new Set([...ldImages, ...domImages, meta("og:image")])]
      .filter((image) => /^https?:/.test(image)),
    sourceUrl: url
  };
}

button.addEventListener("click", async () => {
  button.disabled = true;
  showStatus("正在读取当前页面...");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url?.startsWith("https://www.walmart.com/")) {
      throw new Error("请先打开 Walmart 商品详情页");
    }

    const [{ result: product }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractProduct
    });
    if (!product?.sku || !product?.title) {
      throw new Error("没有识别到商品，请确认当前是商品详情页");
    }

    const settings = await chrome.storage.local.get(["apiRoot", "collectorKey"]);
    const apiRoot = String(settings.apiRoot || "http://127.0.0.1:8000").replace(/\/+$/, "");
    if (!settings.collectorKey) throw new Error("请先配置采集密钥");
    const response = await fetch(`${apiRoot}/api/import-page`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Collector-Key": settings.collectorKey
      },
      body: JSON.stringify(product)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "本地保存失败");
    if (data.product?.duplicateSkipped) {
      showStatus(data.product.duplicateMessage || `SKU 已存在，已跳过保存：${data.product.sku}`, "ok");
      return;
    }

    const stats = data.product.imageStats || {};
    const attempted = Number(stats.attempted || stats.candidates || 0);
    const success = Number(stats.success || 0);
    const rate = attempted ? Math.round(success / attempted * 1000) / 10 : 0;
    showStatus(`采集成功：${data.product.sku} · 图片 ${success}/${attempted} · 成功率 ${rate}%`, "ok");
  } catch (error) {
    showStatus(error.message, "error");
  } finally {
    button.disabled = false;
  }
});

saveSettingsButton.addEventListener("click", async () => {
  const apiRoot = apiRootInput.value.trim().replace(/\/+$/, "");
  const collectorKey = collectorKeyInput.value.trim();
  let originPattern;
  try {
    originPattern = `${new URL(apiRoot).origin}/*`;
  } catch {
    return showStatus("请输入正确的沃选库地址", "error");
  }
  if (!collectorKey) return showStatus("请输入采集密钥", "error");
  const granted = await chrome.permissions.request({ origins: [originPattern] });
  if (!granted) return showStatus("需要允许访问该沃选库地址才能上传采集结果", "error");
  await chrome.storage.local.set({ apiRoot, collectorKey });
  showStatus("采集设置已保存", "ok");
});

batchButton.addEventListener("click", async () => {
  batchButton.disabled = true;
  showStatus("正在启动批量任务...");
  try {
    const response = await chrome.runtime.sendMessage({ action: "start-batch" });
    if (!response?.ok) throw new Error(response?.error || "批量任务启动失败");
    showStatus("批量采集已启动，请勿关闭正在运行的商品标签页", "ok");
  } catch (error) {
    showStatus(error.message, "error");
  } finally {
    batchButton.disabled = false;
  }
});

chrome.storage.local.get(["batchRunnerState", "apiRoot", "collectorKey"]).then((settings) => {
  apiRootInput.value = settings.apiRoot || "http://127.0.0.1:8000";
  collectorKeyInput.value = settings.collectorKey || "";
  const { batchRunnerState } = settings;
  if (batchRunnerState?.running) {
    showStatus("批量任务正在运行", "ok");
  } else if (batchRunnerState?.error) {
    showStatus(`上次启动失败：${batchRunnerState.error}`, "error");
  }
});
