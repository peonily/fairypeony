const FILTERS = [
  { id: "all", label: "All" },
  { id: "top", label: "Tops" },
  { id: "bottom", label: "Bottoms" },
  { id: "outer", label: "Outerwear" },
  { id: "dress", label: "Dresses" },
  { id: "shoes", label: "Shoes" },
  { id: "bag", label: "Bags" },
  { id: "accessory", label: "Accessories" },
];

const SLOT_LABELS = {
  top: "Top",
  bottom: "Bottom",
  dress: "Dress",
  outer: "Outerwear",
  shoes: "Shoes",
  bag: "Bag",
  accessory: "Accessory",
};

const SLOT_ORDER = ["top", "bottom", "dress", "outer", "shoes", "bag", "accessory"];

const SLOT_DEFAULTS = {
  top: { x: 50, y: 32 },
  bottom: { x: 50, y: 58 },
  dress: { x: 50, y: 46 },
  outer: { x: 50, y: 30 },
  shoes: { x: 50, y: 84 },
  bag: { x: 73, y: 57 },
  accessory: { x: 30, y: 16 },
};

const SLOT_ICONS = {
  top: "T",
  bottom: "B",
  dress: "D",
  outer: "O",
  shoes: "S",
  bag: "G",
  accessory: "A",
};

const CATALOG_BATCH_SIZE = 72;
const SCALE_MIN = 0.45;
const SCALE_MAX = 3.2;
const SCALE_STEP = 0.15;

function slotFromName(name) {
  const lower = String(name || "").toLowerCase();
  if (/(shoes|sneaker|sneakers|boots|heels|mary jane|sandals|pumps)/.test(lower)) {
    return "shoes";
  }
  if (/(bag|tote|purse|crossbody|shoulder|handbag|backpack)/.test(lower)) {
    return "bag";
  }
  if (/(dress|gown)/.test(lower)) {
    return "dress";
  }
  if (/(skirt|jeans|pants|trousers|cargo|sweatpants|leggings|shorts|denim|joggers)/.test(lower)) {
    return "bottom";
  }
  if (/(jacket|coat|blazer|motorcycle|leather|windbreaker|cardigan|hoodie zip)/.test(lower)) {
    return "outer";
  }
  if (/(belt|hair|clip|clips|hairpin|socks|leg warmers|hat|beanie|scarf|glove)/.test(lower)) {
    return "accessory";
  }
  return "top";
}

function normalizeUrl(url) {
  if (!url) {
    return "";
  }
  if (url.startsWith("//")) {
    return `https:${url}`;
  }
  return url;
}

const IMAGE_WATERMARK_HINTS = ["fairypeony", "watermark"];

function watermarkPenalty(url) {
  const lower = String(url || "").toLowerCase();
  return IMAGE_WATERMARK_HINTS.reduce((sum, hint) => (lower.includes(hint) ? sum + 10 : sum), 0);
}

function preferNonWatermarked(images) {
  return images
    .map((src, index) => ({ src, index, penalty: watermarkPenalty(src) }))
    .sort((a, b) => a.penalty - b.penalty || a.index - b.index)
    .map((entry) => entry.src);
}

function normalizeImages(images) {
  if (!Array.isArray(images)) {
    return [];
  }
  const normalized = images.map((src) => normalizeUrl(String(src || "").trim())).filter(Boolean);
  return preferNonWatermarked(normalized);
}

function normalizePrice(value) {
  if (!value) {
    return "N/A";
  }
  const price = String(value).trim();
  return price.startsWith("$") ? price : `$${price}`;
}

const RAW_PRODUCTS = Array.isArray(window.FAIRYPEONY_PRODUCTS)
  ? window.FAIRYPEONY_PRODUCTS
  : [];

const seenProductUrls = new Set();
const products = RAW_PRODUCTS.map((item, index) => {
  const name = String(item.name || "").trim();
  const handle = String(item.handle || "").trim();
  const productUrl =
    normalizeUrl(String(item.productUrl || "").trim()) ||
    (handle ? `https://fairypeony.com/products/${handle}` : "");
  const images = normalizeImages(item.images);

  return {
    id: `fp-${item.id || index + 1}`,
    name,
    slot: slotFromName(name),
    productUrl,
    price: normalizePrice(item.price),
    images,
  };
})
  .filter((item) => item.name && item.productUrl && !seenProductUrls.has(item.productUrl))
  .map((item) => {
    seenProductUrls.add(item.productUrl);
    return item;
  });

const productById = new Map(products.map((item) => [item.id, item]));
const productsBySlot = products.reduce((acc, item) => {
  if (!acc[item.slot]) {
    acc[item.slot] = [];
  }
  acc[item.slot].push(item);
  return acc;
}, {});

const els = {
  searchInput: document.getElementById("searchInput"),
  categoryFilters: document.getElementById("categoryFilters"),
  catalogList: document.getElementById("catalogList"),
  catalogMeta: document.getElementById("catalogMeta"),
  outfitBoard: document.getElementById("outfitBoard"),
  placedLayer: document.getElementById("placedLayer"),
  slotSummary: document.getElementById("slotSummary"),
  randomizeBtn: document.getElementById("randomizeBtn"),
  clearBtn: document.getElementById("clearBtn"),
  saveBtn: document.getElementById("saveBtn"),
  boardSaveBtn: document.getElementById("boardSaveBtn"),
};

const state = {
  query: "",
  filter: "all",
  placed: [],
  zCounter: 1,
  catalogItems: [],
  renderedCount: 0,
  searchDebounceTimer: null,
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getById(id) {
  return productById.get(id);
}

function updateSaveButtonState() {
  const hasOutfit = state.placed.length > 0;

  if (els.saveBtn) {
    els.saveBtn.disabled = !hasOutfit;
    els.saveBtn.title = hasOutfit
      ? "Download your current outfit as an image."
      : "Add items to the board to enable saving.";
  }

  if (els.boardSaveBtn) {
    els.boardSaveBtn.hidden = !hasOutfit;
    els.boardSaveBtn.disabled = !hasOutfit;
    els.boardSaveBtn.title = "Download your current outfit as an image.";
  }
}

function findBySlot(slot) {
  return state.placed.filter((entry) => entry.slot === slot);
}

function removeBySlot(slot) {
  state.placed = state.placed.filter((entry) => entry.slot !== slot);
}

function removePlaced(placedId) {
  state.placed = state.placed.filter((entry) => entry.id !== placedId);
  renderBoard();
  renderSummary();
}

function nextImage(img, candidates, fallback) {
  const idx = Number(img.dataset.imgIdx || "0");
  const next = idx + 1;
  if (next < candidates.length) {
    img.dataset.imgIdx = String(next);
    img.src = candidates[next];
    return;
  }
  img.remove();
  fallback.hidden = false;
}

function createThumb(item) {
  const thumb = document.createElement("div");
  thumb.className = "thumb";

  const img = document.createElement("img");
  img.src = item.images[0] || "";
  img.alt = item.name;
  img.loading = "lazy";
  img.dataset.imgIdx = "0";

  const fallback = document.createElement("div");
  fallback.className = "thumb-fallback";
  fallback.textContent = SLOT_ICONS[item.slot];
  fallback.hidden = item.images.length > 0;

  if (item.images.length > 0) {
    img.addEventListener("error", () => nextImage(img, item.images, fallback));
  } else {
    img.remove();
  }

  thumb.append(img, fallback);
  return thumb;
}

function renderFilters() {
  els.categoryFilters.innerHTML = "";
  FILTERS.forEach((filter) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `chip ${state.filter === filter.id ? "active" : ""}`;
    chip.textContent = filter.label;
    chip.addEventListener("click", () => {
      state.filter = filter.id;
      renderFilters();
      renderCatalog();
    });
    els.categoryFilters.appendChild(chip);
  });
}

function filteredProducts() {
  const q = state.query.trim().toLowerCase();
  return products.filter((item) => {
    if (state.filter !== "all" && item.slot !== state.filter) {
      return false;
    }
    if (!q) {
      return true;
    }
    return item.name.toLowerCase().includes(q) || item.price.toLowerCase().includes(q);
  });
}

function buildCatalogCard(item) {
  const card = document.createElement("article");
  card.className = "item-card";
  card.draggable = true;

  card.addEventListener("dragstart", (event) => {
    event.dataTransfer.setData("text/item-id", item.id);
    event.dataTransfer.effectAllowed = "copy";
  });

  const info = document.createElement("div");
  info.className = "item-info";

  const title = document.createElement("h3");
  title.textContent = item.name;

  const price = document.createElement("p");
  price.className = "item-price";
  price.textContent = item.price;

  const meta = document.createElement("div");
  meta.className = "meta-row";

  const tag = document.createElement("span");
  tag.className = "slot-tag";
  tag.textContent = SLOT_LABELS[item.slot];

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const link = document.createElement("a");
  link.href = item.productUrl;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.className = "tiny-link";
  link.textContent = "Product link";

  const add = document.createElement("button");
  add.type = "button";
  add.className = "tiny-btn";
  add.textContent = "Add";
  add.addEventListener("click", () => placeItem(item));

  actions.append(link, add);
  meta.append(tag, actions);
  info.append(title, price, meta);

  card.append(createThumb(item), info);
  return card;
}

function updateCatalogMeta() {
  if (!els.catalogMeta) {
    return;
  }
  const matches = state.catalogItems.length;
  els.catalogMeta.textContent = `${state.renderedCount} shown of ${matches} matches (${products.length} total)`;
}

function appendCatalogBatch() {
  const total = state.catalogItems.length;
  if (state.renderedCount >= total) {
    return;
  }

  const fragment = document.createDocumentFragment();
  const nextEnd = Math.min(state.renderedCount + CATALOG_BATCH_SIZE, total);
  for (let i = state.renderedCount; i < nextEnd; i += 1) {
    fragment.appendChild(buildCatalogCard(state.catalogItems[i]));
  }
  state.renderedCount = nextEnd;
  els.catalogList.appendChild(fragment);
  updateCatalogMeta();
}

function placeItem(item, drop = null) {
  if (!item) {
    return;
  }

  const base = SLOT_DEFAULTS[item.slot];
  const position = drop || {
    x: base.x + Math.random() * 10 - 5,
    y: base.y + Math.random() * 10 - 5,
  };

  state.placed.push({
    id: `placed-${Date.now()}-${Math.round(Math.random() * 9999)}`,
    productId: item.id,
    slot: item.slot,
    x: clamp(position.x, 8, 92),
    y: clamp(position.y, 8, 92),
    scale: 1,
    z: ++state.zCounter,
  });

  renderBoard();
  renderSummary();
}

function renderCatalog() {
  const items = filteredProducts();
  state.catalogItems = items;
  state.renderedCount = 0;
  els.catalogList.innerHTML = "";
  updateCatalogMeta();

  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "panel-note";
    empty.textContent = "No results. Try a broader keyword.";
    els.catalogList.appendChild(empty);
    return;
  }

  appendCatalogBatch();
}

function updateItemScale(placedId, delta) {
  const entry = state.placed.find((item) => item.id === placedId);
  if (!entry) {
    return;
  }
  const current = typeof entry.scale === "number" ? entry.scale : 1;
  entry.scale = clamp(current + delta, SCALE_MIN, SCALE_MAX);
  renderBoard();
}

function makePlacedEl(entry) {
  const item = getById(entry.productId);
  if (!item) {
    return null;
  }

  const box = document.createElement("div");
  box.className = `placed-item ${entry.slot}`;
  box.style.left = `${entry.x}%`;
  box.style.top = `${entry.y}%`;
  box.style.zIndex = String(entry.z);
  box.style.transform = `translate(-50%, -50%) scale(${entry.scale || 1})`;
  box.dataset.placedId = entry.id;

  const img = document.createElement("img");
  img.src = item.images[0] || "";
  img.alt = item.name;
  img.dataset.imgIdx = "0";

  const fallback = document.createElement("div");
  fallback.className = "thumb-fallback";
  fallback.textContent = SLOT_ICONS[item.slot];
  fallback.hidden = item.images.length > 0;

  if (item.images.length > 0) {
    img.addEventListener("error", () => nextImage(img, item.images, fallback));
  } else {
    img.remove();
  }

  const label = document.createElement("div");
  label.className = "placed-label";
  label.textContent = `${item.name} (${item.price})`;

  const controls = document.createElement("div");
  controls.className = "placed-controls";

  const shrink = document.createElement("button");
  shrink.type = "button";
  shrink.className = "placed-ctl-btn";
  shrink.textContent = "-";
  shrink.title = "Shrink";
  shrink.addEventListener("click", (event) => {
    event.stopPropagation();
    updateItemScale(entry.id, -SCALE_STEP);
  });

  const enlarge = document.createElement("button");
  enlarge.type = "button";
  enlarge.className = "placed-ctl-btn";
  enlarge.textContent = "+";
  enlarge.title = "Enlarge";
  enlarge.addEventListener("click", (event) => {
    event.stopPropagation();
    updateItemScale(entry.id, SCALE_STEP);
  });

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "placed-ctl-btn";
  remove.textContent = "x";
  remove.title = "Remove";
  remove.addEventListener("click", (event) => {
    event.stopPropagation();
    removePlaced(entry.id);
  });

  controls.append(shrink, enlarge, remove);
  controls.addEventListener("pointerdown", (event) => event.stopPropagation());

  box.append(img, fallback, controls, label);

  box.addEventListener("dblclick", () => removePlaced(entry.id));
  box.addEventListener("pointerdown", (event) => startDragPlaced(event, box, entry));

  return box;
}

function renderBoard() {
  els.placedLayer.innerHTML = "";
  state.placed
    .slice()
    .sort((a, b) => a.z - b.z)
    .forEach((entry) => {
      const el = makePlacedEl(entry);
      if (el) {
        els.placedLayer.appendChild(el);
      }
    });
  updateSaveButtonState();
}

function renderSummary() {
  els.slotSummary.innerHTML = "";

  SLOT_ORDER.forEach((slot) => {
    const matches = findBySlot(slot)
      .map((entry) => getById(entry.productId))
      .filter(Boolean);
    const row = document.createElement("article");
    row.className = `slot-row ${matches.length ? "" : "empty"}`;

    const label = document.createElement("strong");
    label.textContent = SLOT_LABELS[slot];

    const text = document.createElement("p");
    text.textContent = matches.length
      ? matches.map((item) => `${item.name} (${item.price})`).join(" | ")
      : "Not selected";

    row.append(label, text);

    if (matches.length) {
      const controls = document.createElement("div");
      controls.style.marginTop = "8px";

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "tiny-btn";
      remove.textContent = `Remove ${SLOT_LABELS[slot]}`;
      remove.addEventListener("click", () => {
        removeBySlot(slot);
        renderBoard();
        renderSummary();
      });
      controls.appendChild(remove);

      const links = document.createElement("div");
      links.className = "summary-links";
      matches.forEach((item) => {
        const view = document.createElement("a");
        view.href = item.productUrl;
        view.target = "_blank";
        view.rel = "noopener noreferrer";
        view.textContent = "Open product";
        links.appendChild(view);
      });

      row.append(controls, links);
    }

    els.slotSummary.appendChild(row);
  });
}

function startDragPlaced(event, element, entry) {
  if (event.button !== 0) {
    return;
  }
  const target = event.target;
  if (target && typeof target.closest === "function" && target.closest(".placed-controls")) {
    return;
  }
  event.preventDefault();
  state.zCounter += 1;
  entry.z = state.zCounter;
  element.style.zIndex = String(entry.z);

  const boardRect = els.outfitBoard.getBoundingClientRect();
  const itemRect = element.getBoundingClientRect();
  const offsetX = event.clientX - itemRect.left;
  const offsetY = event.clientY - itemRect.top;

  const onMove = (moveEvent) => {
    const centerX = moveEvent.clientX - boardRect.left - offsetX + itemRect.width / 2;
    const centerY = moveEvent.clientY - boardRect.top - offsetY + itemRect.height / 2;
    const x = clamp((centerX / boardRect.width) * 100, 6, 94);
    const y = clamp((centerY / boardRect.height) * 100, 6, 94);
    entry.x = x;
    entry.y = y;
    element.style.left = `${x}%`;
    element.style.top = `${y}%`;
  };

  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    renderSummary();
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

function randomFromSlot(slot) {
  const pool = productsBySlot[slot] || [];
  if (!pool.length) {
    return null;
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

function randomizeLook() {
  state.placed = [];
  const useDress = Math.random() > 0.6;
  const picks = [];

  if (useDress) {
    picks.push(randomFromSlot("dress"));
  } else {
    picks.push(randomFromSlot("top"), randomFromSlot("bottom"));
  }

  if (Math.random() > 0.45) {
    picks.push(randomFromSlot("outer"));
  }

  picks.push(randomFromSlot("shoes"));

  if (Math.random() > 0.4) {
    picks.push(randomFromSlot("bag"));
  }
  if (Math.random() > 0.4) {
    picks.push(randomFromSlot("accessory"));
  }

  picks.filter(Boolean).forEach((item) => placeItem(item));
  renderBoard();
  renderSummary();
}

function bindDnD() {
  els.outfitBoard.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    els.outfitBoard.classList.add("drag-target");
  });

  els.outfitBoard.addEventListener("dragleave", () => {
    els.outfitBoard.classList.remove("drag-target");
  });

  els.outfitBoard.addEventListener("drop", (event) => {
    event.preventDefault();
    els.outfitBoard.classList.remove("drag-target");

    const id = event.dataTransfer.getData("text/item-id");
    const item = getById(id);
    if (!item) {
      return;
    }

    const rect = els.outfitBoard.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    placeItem(item, { x, y });
  });
}

function bindCatalogInfiniteScroll() {
  let ticking = false;
  els.catalogList.addEventListener("scroll", () => {
    if (ticking) {
      return;
    }
    ticking = true;
    window.requestAnimationFrame(() => {
      const nearBottom =
        els.catalogList.scrollTop + els.catalogList.clientHeight >=
        els.catalogList.scrollHeight - 260;
      if (nearBottom) {
        appendCatalogBatch();
      }
      ticking = false;
    });
  });
}

function waitForImageLoad(img) {
  return new Promise((resolve, reject) => {
    if (!img) {
      reject(new Error("Missing image element"));
      return;
    }
    if (img.complete && img.naturalWidth > 0) {
      resolve(img);
      return;
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image failed to load"));
  });
}

function drawContain(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) {
    return;
  }
  const scale = Math.min(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

async function loadImageForCanvas(src, objectUrls, cache) {
  if (!src) {
    return null;
  }
  if (cache.has(src)) {
    return cache.get(src);
  }
  const promise = (async () => {
    const response = await fetch(src, { mode: "cors", credentials: "omit" });
    if (!response.ok) {
      throw new Error(`Failed to fetch image (HTTP ${response.status})`);
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    objectUrls.push(objectUrl);

    const img = new Image();
    img.decoding = "async";
    img.src = objectUrl;
    await waitForImageLoad(img);
    return img;
  })();

  cache.set(src, promise);
  return promise;
}

async function exportBoardImage() {
  if (!els.outfitBoard) {
    return;
  }

  const boardRect = els.outfitBoard.getBoundingClientRect();
  if (boardRect.width <= 0 || boardRect.height <= 0) {
    return;
  }

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(boardRect.width * dpr);
  canvas.height = Math.round(boardRect.height * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas is not available");
  }
  ctx.scale(dpr, dpr);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, boardRect.width, boardRect.height);

  const objectUrls = [];
  const cache = new Map();

  try {
    const drawList = state.placed
      .slice()
      .sort((a, b) => a.z - b.z)
      .map((entry) => {
        const el = els.placedLayer.querySelector(`[data-placed-id=\"${entry.id}\"]`);
        if (!el) {
          return null;
        }
        const imgEl = el.querySelector("img");
        const rect = (imgEl || el).getBoundingClientRect();
        const src = imgEl ? imgEl.currentSrc || imgEl.src || "" : "";
        return { entry, rect, src };
      })
      .filter(Boolean);

    for (const item of drawList) {
      const x = item.rect.left - boardRect.left;
      const y = item.rect.top - boardRect.top;
      const w = item.rect.width;
      const h = item.rect.height;
      if (w <= 0 || h <= 0) {
        continue;
      }

      if (item.src) {
        try {
          const img = await loadImageForCanvas(item.src, objectUrls, cache);
          if (img) {
            drawContain(ctx, img, x, y, w, h);
            continue;
          }
        } catch (err) {
          // Fallback to placeholder.
        }
      }

      ctx.fillStyle = "#f6e7d8";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#8f6e56";
      ctx.font = "700 54px Archivo, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(SLOT_ICONS[item.entry.slot] || "?", x + w / 2, y + h / 2);
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) {
      throw new Error("Export failed");
    }

    const url = URL.createObjectURL(blob);
    const date = new Date();
    const ymd = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
    const a = document.createElement("a");
    a.href = url;
    a.download = `fairypeony-outfit-${ymd}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  } finally {
    objectUrls.forEach((u) => URL.revokeObjectURL(u));
  }
}

async function handleSaveImage() {
  if (!els.saveBtn) {
    return;
  }
  const prevText = els.saveBtn.textContent;
  els.saveBtn.disabled = true;
  els.saveBtn.textContent = "Saving...";

  try {
    await exportBoardImage();
  } catch (err) {
    console.error(err);
    alert("Couldn't save the image. Some image hosts block exporting to PNG.");
  } finally {
    els.saveBtn.textContent = prevText;
    updateSaveButtonState();
  }
}

function init() {
  renderFilters();
  renderCatalog();
  renderBoard();
  renderSummary();
  bindDnD();
  bindCatalogInfiniteScroll();
  updateSaveButtonState();

  if (products.length === 0 && els.catalogMeta) {
    els.catalogMeta.textContent =
      "No product feed loaded. Make sure products.js is present in this folder.";
  }

  els.searchInput.addEventListener("input", (event) => {
    const value = event.target.value;
    window.clearTimeout(state.searchDebounceTimer);
    state.searchDebounceTimer = window.setTimeout(() => {
      state.query = value;
      renderCatalog();
    }, 120);
  });

  els.clearBtn.addEventListener("click", () => {
    state.placed = [];
    renderBoard();
    renderSummary();
  });

  els.randomizeBtn.addEventListener("click", randomizeLook);

  if (els.saveBtn) {
    els.saveBtn.addEventListener("click", () => {
      handleSaveImage();
    });
  }

  if (els.boardSaveBtn) {
    els.boardSaveBtn.addEventListener("click", () => {
      handleSaveImage();
    });
  }
}

init();
