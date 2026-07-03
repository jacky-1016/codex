const shareId = location.pathname.split("/").filter(Boolean).pop();
const grid = document.querySelector("#giftGrid");
const empty = document.querySelector("#giftEmpty");
const toast = document.querySelector("#giftToast");
const claimModal = document.querySelector("#claimModal");
const claimForm = document.querySelector("#claimForm");
const claimProduct = document.querySelector("#claimProduct");
const confirmClaimButton = document.querySelector("#confirmClaimButton");
let shareProducts = [];
let selectedProduct = null;
let giftClaimCompleted = false;

document.addEventListener("error", (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement)) return;
  const thumbnail = image.closest(".gift-thumbnail");
  if (thumbnail) {
    thumbnail.remove();
    return;
  }
  image.hidden = true;
}, true);

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2200);
}

function productImages(product) {
  return [...new Set([product.image, ...(product.images || [])].filter(Boolean))].slice(0, 6);
}

function setClaimButtonsDisabled(disabled, claimedSku = "") {
  grid.querySelectorAll(".claim-button").forEach((button) => {
    button.disabled = disabled;
    if (!disabled) {
      button.textContent = "Claim Now";
      return;
    }
    button.textContent = button.dataset.sku === claimedSku ? "Claimed" : "Unavailable";
  });
}

async function loadGiftPage() {
  try {
    const response = await fetch(`/api/shares/${encodeURIComponent(shareId)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "This gift link is invalid or has expired.");
    shareProducts = data.share.products || [];
    grid.innerHTML = shareProducts.map((product) => {
      const images = productImages(product);
      return `
        <article class="gift-card">
          <div class="gift-gallery">
            <div class="gift-main-image">
              ${images[0]
                ? `<img src="${escapeHtml(images[0])}" alt="${escapeHtml(product.title)}" data-gift-main="${escapeHtml(product.sku)}">`
                : "<span>No image available</span>"}
            </div>
            ${images.length > 1 ? `
              <div class="gift-thumbnails">
                ${images.map((image, index) => `
                  <button class="gift-thumbnail ${index === 0 ? "active" : ""}" type="button" data-gift-image="${escapeHtml(image)}" data-gift-sku="${escapeHtml(product.sku)}" aria-label="View image ${index + 1}">
                    <img src="${escapeHtml(image)}" alt="">
                  </button>
                `).join("")}
              </div>
            ` : '<div class="gift-thumbnails-placeholder"></div>'}
          </div>
          <div class="gift-content">
            <h2>${escapeHtml(product.title)}</h2>
            <button class="claim-button" data-sku="${escapeHtml(product.sku)}">Claim Now</button>
          </div>
        </article>
      `;
    }).join("");
  } catch (error) {
    grid.hidden = true;
    empty.hidden = false;
    empty.textContent = error.message || "This gift link is invalid or has expired.";
  }
}

function closeClaimModal() {
  claimModal.hidden = true;
  document.body.style.overflow = "";
  selectedProduct = null;
  claimForm.reset();
}

grid.addEventListener("click", (event) => {
  const thumbnail = event.target.closest("[data-gift-image]");
  if (thumbnail) {
    const card = thumbnail.closest(".gift-card");
    const mainImage = card?.querySelector("[data-gift-main]");
    if (mainImage) {
      mainImage.src = thumbnail.dataset.giftImage;
      card.querySelectorAll(".gift-thumbnail")
        .forEach((item) => item.classList.toggle("active", item === thumbnail));
    }
    return;
  }
  const button = event.target.closest(".claim-button");
  if (!button) return;
  if (giftClaimCompleted) return;
  selectedProduct = shareProducts.find((product) => product.sku === button.dataset.sku);
  if (!selectedProduct) return;
  const images = productImages(selectedProduct);
  claimProduct.innerHTML = `
    <div class="claim-product-images">
      ${images.map((image) => `<img src="${escapeHtml(image)}" alt="${escapeHtml(selectedProduct.title)}">`).join("")}
    </div>
    <strong>${escapeHtml(selectedProduct.title)}</strong>
  `;
  claimModal.hidden = false;
  document.body.style.overflow = "hidden";
  document.querySelector("#giftCode").focus();
});

document.querySelector("#closeClaimModal").addEventListener("click", closeClaimModal);
claimModal.addEventListener("click", (event) => {
  if (event.target === claimModal) closeClaimModal();
});

claimForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!selectedProduct) return;

  confirmClaimButton.disabled = true;
  confirmClaimButton.textContent = "Submitting...";
  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        shareId,
        sku: selectedProduct.sku,
        giftCode: document.querySelector("#giftCode").value
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to claim this gift.");
    giftClaimCompleted = true;
    setClaimButtonsDisabled(true, selectedProduct.sku);
    closeClaimModal();
    showToast(`Gift claimed successfully. Order number: ${data.order.id}`);
  } catch (error) {
    showToast(error.message);
  } finally {
    confirmClaimButton.disabled = false;
    confirmClaimButton.textContent = "Confirm Gift Claim";
  }
});

loadGiftPage();
