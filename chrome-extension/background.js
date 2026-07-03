let batchRunning = false;
let workerTabId = null;
const BATCH_WATCHDOG_ALARM = "woxuanku-batch-watchdog";

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function api(path, options = {}) {
  const settings = await chrome.storage.local.get(["apiRoot", "collectorKey"]);
  const apiRoot = String(settings.apiRoot || "http://127.0.0.1:8000").replace(/\/+$/, "");
  const collectorKey = String(settings.collectorKey || "");
  if (!collectorKey) throw new Error("请先在采集器中配置采集密钥");
  const response = await fetch(`${apiRoot}${path}`, {
    headers: {
      "Content-Type": "application/json",
      "X-Collector-Key": collectorKey
    },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "本地服务请求失败");
  return data;
}

function extractProductFromPage() {
  const bodyText = document.body?.innerText || "";
  const verification = /robot or human|verify your identity|captcha|press and hold/i.test(bodyText);
  const walk = (value, products) => {
    if (!value) return;
    if (Array.isArray(value)) return value.forEach((item) => walk(item, products));
    if (typeof value !== "object") return;
    const type = value["@type"];
    if (type === "Product" || Array.isArray(type) && type.includes("Product")) products.push(value);
    Object.values(value).forEach((item) => walk(item, products));
  };
  const products = [];
  document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
    try { walk(JSON.parse(script.textContent), products); } catch {}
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
  const srcsetUrls = (value) => String(value || "")
    .split(",")
    .map((entry) => {
      const [candidate, descriptor = ""] = entry.trim().split(/\s+/);
      const score = descriptor.endsWith("w")
        ? Number.parseInt(descriptor, 10)
        : descriptor.endsWith("x")
          ? Number.parseFloat(descriptor) * 1000
          : 0;
      return { candidate, score };
    })
    .filter((entry) => entry.candidate?.startsWith("http"))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.candidate);
  const hdWalmartImageUrl = (value) => {
    try {
      const parsed = new URL(value);
      const hostname = parsed.hostname.toLowerCase();
      if (hostname === "walmartimages.com" || hostname.endsWith(".walmartimages.com")) {
        parsed.searchParams.set("odnHeight", "2000");
        parsed.searchParams.set("odnWidth", "2000");
        parsed.searchParams.set("odnBg", "FFFFFF");
        parsed.searchParams.delete("odnDynImageQuality");
        parsed.searchParams.delete("odnQuality");
        return parsed.href;
      }
    } catch {}
    return value;
  };
  const url = location.href;
  const skuMatch = url.match(/\/ip\/(?:[^/]+\/)?(\d+)(?:[/?]|$)/);
  const ldImages = Array.isArray(ld.image) ? ld.image : ld.image ? [ld.image] : [];
  const domImages = [...document.querySelectorAll(
    'img[data-testid="hero-image"], img[data-testid*="media-thumbnail"], [data-testid*="media-thumbnail"] img, img[loading="eager"]'
  )].flatMap((image) => {
    const srcset = [
      ...srcsetUrls(image.srcset),
      ...srcsetUrls(image.getAttribute("data-srcset"))
    ];
    return [...srcset, image.dataset?.src, image.src, image.currentSrc];
  }).filter(Boolean);
  const priceText = String(
    offers.price ||
    text('[itemprop="price"]', '[data-testid="price-wrap"]', '[data-automation-id="product-price"]')
  );
  return {
    verification,
    sku: skuMatch?.[1] || ld.sku || "",
    title: ld.name || meta("og:title") || text("h1"),
    price: Number(priceText.replace(/[^0-9.]/g, "")) || 0,
    description: ld.description || meta("description") || meta("og:description") ||
      text('[data-testid="product-description"]', '[data-automation-id="product-description"]'),
    images: [...new Set([...ldImages, ...domImages, meta("og:image")].map(hdWalmartImageUrl))]
      .filter((image) => /^https?:/.test(image)),
    sourceUrl: url
  };
}

function waitForTabLoaded(tabId) {
  return new Promise((resolve, reject) => {
    chrome.tabs.get(tabId).then((tab) => {
      if (tab.status === "complete") {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }).catch(() => {});
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error("商品页加载超时"));
    }, 60000);
    const listener = (updatedId, changeInfo) => {
      if (updatedId === tabId && changeInfo.status === "complete") {
        clearTimeout(timeout);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function readProductWhenReady(tabId) {
  const deadline = Date.now() + 2 * 60 * 1000;
  while (Date.now() < deadline) {
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: extractProductFromPage
      });
      if (result?.title && result?.sku && !result.verification) {
        await chrome.action.setBadgeText({ text: "" });
        return result;
      }
      if (result?.verification) {
        await chrome.action.setBadgeBackgroundColor({ color: "#e58b16" });
        await chrome.action.setBadgeText({ text: "验证" });
      }
    } catch {}
    await sleep(2000);
  }
  await chrome.action.setBadgeText({ text: "" });
  throw new Error("等待商品页面或人工验证超过 2 分钟，已跳过该 SKU");
}

async function reportResult(sku, status, message = "") {
  return api("/api/batch/result", {
    method: "POST",
    body: JSON.stringify({ sku, status, message })
  });
}

async function openWorkerTab(existingTab, url) {
  if (existingTab?.id) {
    try {
      return await chrome.tabs.update(existingTab.id, { url, active: true });
    } catch {}
  }
  return chrome.tabs.create({ url, active: true });
}

async function closeWorkerTab(tab) {
  const tabId = tab?.id || workerTabId;
  if (!tabId) return null;
  try {
    await chrome.tabs.remove(tabId);
  } catch {}
  workerTabId = null;
  await chrome.storage.local.remove("workerTabId");
  return null;
}

async function setRunnerState(state) {
  await chrome.storage.local.set({ batchRunnerState: state });
}

async function runBatch(firstPayload = null) {
  if (batchRunning) return;
  batchRunning = true;
  let workerTab = workerTabId ? { id: workerTabId } : null;
  let runnerError = "";

  try {
    await setRunnerState({ running: true, error: "", updatedAt: Date.now() });
    await chrome.alarms.create(BATCH_WATCHDOG_ALARM, { periodInMinutes: 1 });
    let payload = firstPayload;
    while (true) {
      const { batch, item } = payload || await api("/api/batch/next", {
          method: "POST",
          body: "{}"
        });
      payload = null;
      if (!item) break;

      try {
        const url = `https://www.walmart.com/ip/${encodeURIComponent(item.sku)}`;
        workerTab = await openWorkerTab(workerTab, url);
        workerTabId = workerTab.id;
        await chrome.storage.local.set({ workerTabId });
        await waitForTabLoaded(workerTab.id);
        await sleep(3000);
        const product = await readProductWhenReady(workerTab.id);
        product.sku = item.sku;
        const saved = await api("/api/import-page", {
          method: "POST",
          body: JSON.stringify(product)
        });
        if (saved.product?.duplicateSkipped) {
          await reportResult(item.sku, "success", saved.product.duplicateMessage || "SKU 已存在，已跳过保存");
          continue;
        }
        const stats = saved.product?.imageStats || {};
        const attempted = Number(stats.attempted || stats.candidates || 0);
        const success = Number(stats.success || 0);
        const rate = attempted ? Math.round(success / attempted * 1000) / 10 : 0;
        await reportResult(
          item.sku,
          "success",
          `采集完成 · 图片 ${success}/${attempted} · 成功率 ${rate}% · 失败 ${Number(stats.failed || 0)} · 重复 ${Number(stats.duplicates || 0)}`
        );
      } catch (error) {
        await reportResult(item.sku, "failed", error.message);
        workerTab = await closeWorkerTab(workerTab);
        await sleep(3000);
      }

      const min = Number(batch.minDelay || 8);
      const max = Number(batch.maxDelay || 15);
      await sleep((min + Math.random() * Math.max(0, max - min)) * 1000);
    }
  } catch (error) {
    runnerError = error.message;
    throw error;
  } finally {
    batchRunning = false;
    await setRunnerState({ running: false, error: runnerError, updatedAt: Date.now() });
    await chrome.action.setBadgeText({ text: "" });
    if (!runnerError) await chrome.alarms.clear(BATCH_WATCHDOG_ALARM);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action !== "start-batch") return;
  api("/api/batch/next", { method: "POST", body: "{}" })
    .then((payload) => {
      if (!payload.item) {
        throw new Error("没有待处理的批量任务，请先在沃选库中创建");
      }
      runBatch(payload).catch(() => {});
      sendResponse({ ok: true });
    })
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});

chrome.runtime.onInstalled.addListener(async () => {
  const settings = await chrome.storage.local.get(["apiRoot", "batchRunnerState"]);
  await chrome.storage.local.set({
    apiRoot: settings.apiRoot || "http://127.0.0.1:8000",
    batchRunnerState: settings.batchRunnerState ||
      { running: false, error: "", updatedAt: Date.now() }
  });
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== BATCH_WATCHDOG_ALARM || batchRunning) return;
  const settings = await chrome.storage.local.get(["batchRunnerState"]);
  if (!settings.batchRunnerState?.running) {
    await chrome.alarms.clear(BATCH_WATCHDOG_ALARM);
    return;
  }
  runBatch().catch(() => {});
});
