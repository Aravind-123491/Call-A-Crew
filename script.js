// CallACrew frontend (MongoDB API backend)
// Configure API_BASE_URL for your environment.
const CONFIG = {
  API_BASE_URL: window.CALLACREW_API_BASE_URL || "http://localhost:5000/api",
  ADMIN_EMAIL: "", // set via backend/env; director admin login is preferred
  DESK_PHONE: "Updating soon",
  DESK_EMAIL: "Updating soon",
  WHATSAPP_NUMBER: "", // set when ready (digits only, e.g. 91XXXXXXXXXX)
  THEME_STORAGE_KEY: "callacrew_theme",
  TOKEN_STORAGE_KEY: "callacrew_token",
  DEFAULT_THEME: "obsidian",
  MAX_IMAGES: 6,
  MAX_IMAGE_SIZE_MB: 5
};

const TRADES = [
  "Electrician",
  "Plumber",
  "Carpenter",
  "Mechanic",
  "AC & Appliance",
  "Painter",
  "Cleaning",
  "Pest Control",
  "Mason / Civil"
];

let currentUser = null;
let authMode = "login";
let allContractors = [];
let lightboxState = { images: [], index: 0, title: "" };
let lastScrollY = 0;
let activeRequestContractor = null;

document.addEventListener("DOMContentLoaded", async () => {
  initTheme();
  initTopbarScrollBehavior();
  bindEvents();
  populateTradeSelects();
  syncDeskDetails();
  await restoreSession();
  await loadContractors();
});

function apiUrl(path) {
  return `${CONFIG.API_BASE_URL.replace(/\/$/, "")}${path}`;
}

function getToken() {
  return localStorage.getItem(CONFIG.TOKEN_STORAGE_KEY) || "";
}

function setToken(token) {
  if (token) localStorage.setItem(CONFIG.TOKEN_STORAGE_KEY, token);
  else localStorage.removeItem(CONFIG.TOKEN_STORAGE_KEY);
}

async function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  // Don't force JSON content-type for FormData
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let res;
  try {
    res = await fetch(apiUrl(path), { ...options, headers });
  } catch (_networkErr) {
    throw new Error(`Cannot connect to API (${CONFIG.API_BASE_URL}). Make sure the backend server is running.`);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function bindEvents() {
  document.addEventListener("keydown", handleGlobalKeydown);

  // Delegated actions for contractor cards
  const results = document.getElementById("resultsList");
  results.addEventListener("click", (e) => {
    const actionBtn = e.target.closest("[data-action]");
    if (actionBtn) {
      const action = actionBtn.dataset.action;
      const card = actionBtn.closest("[data-contractor-id]");
      const contractor = allContractors.find((c) => c.id === card?.dataset.contractorId);
      if (!contractor) return;

      if (action === "request") openContactModal(contractor);
      if (action === "delete") deleteContractor(contractor.id, contractor.name);
      return;
    }

    const thumb = e.target.closest(".project-thumb");
    if (thumb) {
      const card = thumb.closest("[data-contractor-id]");
      const contractor = allContractors.find((c) => c.id === card?.dataset.contractorId);
      if (!contractor) return;
      const index = Number(thumb.dataset.index || 0);
      openLightbox(contractor.project_images || [], index, contractor.name);
    }
  });

  // Request form
  const requestForm = document.getElementById("requestForm");
  if (requestForm) requestForm.addEventListener("submit", submitRequestForm);
}

function populateTradeSelects() {
  const tradeSelect = document.getElementById("tradeSelect");
  const pubTrade = document.getElementById("pubTrade");
  const chips = document.getElementById("tradeChips");

  const optionsHtml = ['<option value="all">All Trades</option>']
    .concat(TRADES.map((t) => `<option value="${escapeAttr(t)}">${escapeHtml(t)}</option>`))
    .join("");
  tradeSelect.innerHTML = optionsHtml;

  pubTrade.innerHTML = TRADES.map((t) => `<option value="${escapeAttr(t)}">${escapeHtml(t)}</option>`).join("");

  chips.innerHTML = ['<button type="button" class="chip-btn active" data-trade="all">All Crews</button>']
    .concat(TRADES.map((t) => `<button type="button" class="chip-btn" data-trade="${escapeAttr(t)}">${escapeHtml(t)}</button>`))
    .join("");

  chips.addEventListener("click", (e) => {
    const btn = e.target.closest(".chip-btn");
    if (!btn) return;
    selectQuickTrade(btn.dataset.trade || "all");
  });
}

function syncDeskDetails() {
  const phoneEls = document.querySelectorAll("[data-desk-phone]");
  const emailEls = document.querySelectorAll("[data-desk-email]");
  phoneEls.forEach((el) => { el.textContent = CONFIG.DESK_PHONE || "Updating soon"; });
  emailEls.forEach((el) => { el.textContent = CONFIG.DESK_EMAIL || "Updating soon"; });

  const wa = document.getElementById("supportWhatsAppLink");
  if (wa) {
    if (CONFIG.WHATSAPP_NUMBER) {
      wa.href = `https://wa.me/${CONFIG.WHATSAPP_NUMBER}?text=${encodeURIComponent("Hi CallACrew, I need help finding a contractor.")}`;
      wa.classList.remove("disabled-link");
      wa.removeAttribute("aria-disabled");
      wa.textContent = "Chat on WhatsApp";
    } else {
      wa.href = "#";
      wa.classList.add("disabled-link");
      wa.setAttribute("aria-disabled", "true");
      wa.textContent = "WhatsApp (Updating soon)";
    }
  }
}

function showConfirmBanner(message) {
  const banner = document.getElementById("confirmBanner");
  const text = document.getElementById("confirmBannerText");
  if (text && message) text.textContent = message;
  if (banner) banner.classList.remove("hidden");
}

function hideConfirmBanner() {
  const banner = document.getElementById("confirmBanner");
  if (banner) banner.classList.add("hidden");
}

function initTopbarScrollBehavior() {
  const topbar = document.getElementById("siteTopbar");
  if (!topbar) return;
  lastScrollY = window.scrollY || 0;

  window.addEventListener(
    "scroll",
    () => {
      const currentY = window.scrollY || 0;
      const topbarHeight = topbar.offsetHeight || 76;

      if (currentY <= 12) {
        topbar.classList.remove("topbar-hidden");
      } else if (currentY > lastScrollY && currentY > topbarHeight) {
        topbar.classList.add("topbar-hidden");
      } else if (currentY < lastScrollY) {
        topbar.classList.remove("topbar-hidden");
      }

      lastScrollY = currentY;
    },
    { passive: true }
  );
}

function initTheme() {
  const saved = localStorage.getItem(CONFIG.THEME_STORAGE_KEY) || CONFIG.DEFAULT_THEME;
  applyTheme(saved);
}

function applyTheme(themeName) {
  const valid = ["obsidian", "navy", "emerald"].includes(themeName) ? themeName : CONFIG.DEFAULT_THEME;
  document.documentElement.setAttribute("data-theme", valid);
  localStorage.setItem(CONFIG.THEME_STORAGE_KEY, valid);
  const picker = document.getElementById("themeSelect");
  if (picker && picker.value !== valid) picker.value = valid;
}

function isAdminUser() {
  if (!currentUser) return false;
  if (currentUser.role === "admin") return true;
  const configured = (CONFIG.ADMIN_EMAIL || "").trim().toLowerCase();
  if (!configured) return false;
  return (currentUser.email || "").trim().toLowerCase() === configured;
}

function handleGlobalKeydown(event) {
  const lightbox = document.getElementById("lightboxModal");
  if (!lightbox.classList.contains("hidden")) {
    if (event.key === "Escape") closeLightbox();
    if (event.key === "ArrowLeft") stepLightbox(-1);
    if (event.key === "ArrowRight") stepLightbox(1);
    return;
  }

  if (event.key === "Escape") {
    closeAuthModal();
    closeContactModal();
    closeHelpModal();
    closeMyRequests();
  }
}

function handleBackdropClose(event, closeFn) {
  if (event.target === event.currentTarget) closeFn();
}

async function restoreSession() {
  const token = getToken();
  if (!token) {
    updateAuthUI(null);
    return;
  }
  try {
    const data = await apiFetch("/auth/me");
    updateAuthUI(data.user || null);
  } catch (_err) {
    setToken("");
    updateAuthUI(null);
  }
}

function updateAuthUI(user) {
  currentUser = user;
  const userStatus = document.getElementById("userStatus");
  const memberRoleBadge = document.getElementById("memberRoleBadge");
  const authActionBtn = document.getElementById("authActionBtn");
  const logoutBtn = document.getElementById("logoutBtn");
  const publishBtn = document.getElementById("publishBtn");
  const publisherPanel = document.getElementById("publisherPanel");

  if (user) {
    const admin = isAdminUser();
    userStatus.textContent = user.name || user.username || user.email;
    authActionBtn.classList.add("hidden");
    logoutBtn.classList.remove("hidden");
    publishBtn.classList.toggle("hidden", !admin);
    memberRoleBadge.classList.toggle("hidden", admin);
    const myReqBtn = document.getElementById("myRequestsBtn");
    if (myReqBtn) myReqBtn.classList.toggle("hidden", admin); // show for logged-in customers
    if (!admin) publisherPanel.classList.add("hidden");
  } else {
    userStatus.textContent = "Guest";
    memberRoleBadge.classList.add("hidden");
    authActionBtn.classList.remove("hidden");
    logoutBtn.classList.add("hidden");
    publishBtn.classList.add("hidden");
    publisherPanel.classList.add("hidden");
    const myReqBtn = document.getElementById("myRequestsBtn");
    if (myReqBtn) myReqBtn.classList.add("hidden");
  }

  handleSearch();
}

function openAuthModal() {
  document.getElementById("authMessage").textContent = "";
  document.getElementById("authModal").classList.remove("hidden");
}

function closeAuthModal() {
  document.getElementById("authModal").classList.add("hidden");
}

function switchAuthMode(mode) {
  authMode = mode === "signup" ? "signup" : "login";
  document.getElementById("loginTab").classList.toggle("active", authMode === "login");
  document.getElementById("signupTab").classList.toggle("active", authMode === "signup");
  document.getElementById("authTitle").textContent =
    authMode === "login" ? "Log In to CallACrew" : "Create Your CallACrew Account";
  document.getElementById("authSubmitBtn").textContent =
    authMode === "login" ? "Log In" : "Create Account";
  document.getElementById("authMessage").textContent = "";
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  const msg = document.getElementById("authMessage");
  msg.textContent = "Please wait...";

  try {
    const path = authMode === "login" ? "/auth/login" : "/auth/register";
    const data = await apiFetch(path, {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
    setToken(data.token);
    updateAuthUI(data.user);
    closeAuthModal();
    if (authMode === "signup") {
      showConfirmBanner("Account created successfully. You are now logged in.");
    }
  } catch (err) {
    msg.textContent = err.message || "Something went wrong";
  }
}

async function logoutUser() {
  setToken("");
  updateAuthUI(null);
}

function togglePublishPanel() {
  if (!isAdminUser()) return;
  document.getElementById("publisherPanel").classList.toggle("hidden");
}

function validateImageFiles(files) {
  const list = Array.from(files || []);
  if (list.length > CONFIG.MAX_IMAGES) {
    return `You can upload up to ${CONFIG.MAX_IMAGES} images.`;
  }
  for (const file of list) {
    if (!file.type.startsWith("image/")) {
      return `"${file.name}" is not an image file.`;
    }
    const sizeMb = file.size / (1024 * 1024);
    if (sizeMb > CONFIG.MAX_IMAGE_SIZE_MB) {
      return `"${file.name}" is too large (${sizeMb.toFixed(1)} MB). Max size is ${CONFIG.MAX_IMAGE_SIZE_MB} MB.`;
    }
  }
  return "";
}

async function publishContractor(event) {
  event.preventDefault();
  if (!isAdminUser()) {
    alert("Only the admin can publish contractors.");
    return;
  }

  const submitBtn = document.getElementById("publishSubmitBtn");
  const imageFiles = document.getElementById("pubImages").files;
  const validationError = validateImageFiles(imageFiles);
  if (validationError) {
    alert(validationError);
    return;
  }

  const formData = new FormData();
  formData.append("name", document.getElementById("pubName").value.trim());
  formData.append("trade", document.getElementById("pubTrade").value);
  formData.append("city", document.getElementById("pubCity").value.trim());
  formData.append("rate", document.getElementById("pubRate").value.trim());
  formData.append("experience", document.getElementById("pubExp").value.trim());
  formData.append("projects", document.getElementById("pubProjects").value.trim());
  for (const file of Array.from(imageFiles || [])) {
    formData.append("images", file);
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "Publishing...";

  try {
    await apiFetch("/contractors", { method: "POST", body: formData });
    document.getElementById("publishForm").reset();
    await loadContractors();
  } catch (err) {
    alert(err.message || "Could not publish contractor.");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Add to Directory";
  }
}

async function deleteContractor(id, name) {
  if (!isAdminUser()) {
    alert("Only the admin can delete contractors.");
    return;
  }
  if (!confirm(`Delete "${name}" from the directory? This cannot be undone.`)) return;

  try {
    await apiFetch(`/contractors/${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadContractors();
  } catch (err) {
    alert(err.message || "Could not delete contractor.");
  }
}

async function loadContractors() {
  const countEl = document.getElementById("resultCount");
  countEl.textContent = "Loading...";

  try {
    // Load all (server supports filters too; we keep client filtering for instant UX)
    const data = await apiFetch("/contractors");
    allContractors = Array.isArray(data.contractors) ? data.contractors : [];
    handleSearch();
  } catch (err) {
    countEl.textContent = "Error loading";
    document.getElementById("resultsList").innerHTML =
      `<div class="empty-state"><p class="muted">Failed to load contractors: ${escapeHtml(err.message)}</p><p class="muted small">Make sure the MongoDB API server is running and <code>API_BASE_URL</code> is correct.</p></div>`;
  }
}

function selectQuickTrade(trade) {
  document.getElementById("tradeSelect").value = trade;
  syncChipState(trade);
  handleSearch();
}

function syncChipState(activeTrade) {
  document.querySelectorAll(".chip-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.trade === activeTrade);
  });
}

function handleSearch(event) {
  if (event) event.preventDefault();
  const selectedTrade = document.getElementById("tradeSelect").value;
  const cityQuery = document.getElementById("cityInput").value.trim().toLowerCase();
  syncChipState(selectedTrade);

  const filtered = allContractors.filter((item) => {
    const matchesTrade = selectedTrade === "all" || item.trade === selectedTrade;
    const haystack = `${item.city || ""} ${item.name || ""} ${(item.projects || []).join(" ")}`.toLowerCase();
    const matchesCity = !cityQuery || haystack.includes(cityQuery);
    return matchesTrade && matchesCity;
  });

  renderContractors(filtered);
}

function renderContractors(list) {
  const container = document.getElementById("resultsList");
  const countEl = document.getElementById("resultCount");
  countEl.textContent = `${list.length} ${list.length === 1 ? "Crew" : "Crews"} Available`;

  if (!list.length) {
    container.innerHTML = `
      <div class="empty-state">
        <p class="muted">No contractors matched your filter yet.</p>
        <p class="muted small">Try another trade or town, or message CallACrew and we’ll help you find one.</p>
      </div>`;
    return;
  }

  const admin = isAdminUser();

  container.innerHTML = list.map((c) => {
    const projectItems = Array.isArray(c.projects) ? c.projects.filter(Boolean) : String(c.projects || "").split(/[\n;]+/).map(s => s.trim()).filter(Boolean);
    const images = Array.isArray(c.project_images) ? c.project_images.filter(Boolean) : [];
    const verifiedBadge = c.verified ? `<span class="verified-badge" title="Verified by CallACrew">Verified</span>` : "";

    const galleryHtml = images.length
      ? `<div class="project-gallery">
           ${images.map((url, idx) => `
             <img
               src="${escapeAttr(url)}"
               alt="${escapeAttr(c.name || "Contractor")} project photo ${idx + 1}"
               class="project-thumb"
               loading="lazy"
               data-index="${idx}"
               onerror="this.style.display='none'"
             />`).join("")}
         </div>`
      : "";

    const projectsHtml = projectItems.length || images.length
      ? `<div class="projects-box">
           <span class="projects-label">Completed Works &amp; Projects</span>
           ${projectItems.length ? `<ul class="projects-list">${projectItems.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}</ul>` : ""}
           ${galleryHtml}
         </div>`
      : `<p class="no-projects">Verified CallACrew specialist &bull; Portfolio coming soon</p>`;

    return `
      <article class="contractor-card" data-contractor-id="${escapeAttr(c.id)}">
        <div>
          <div class="card-top">
            <div class="card-top-left">
              <span class="trade-chip">${escapeHtml(c.trade || "Trade")}</span>
              ${verifiedBadge}
            </div>
            <span class="muted small">${escapeHtml(c.city || "")}</span>
          </div>
          <h3 class="contractor-name">${escapeHtml(c.name || "Unnamed Crew")}</h3>
          <div class="meta-row">
            <span><strong>Visit:</strong> ${escapeHtml(c.rate || "On request")}</span>
            <span><strong>Exp:</strong> ${escapeHtml(c.experience || "Verified")}</span>
          </div>
          <div style="margin-top: 0.9rem;">
            ${projectsHtml}
          </div>
        </div>

        <div class="card-actions">
          <button type="button" class="btn-secondary full" data-action="request">
            Request Number from CallACrew
          </button>
          ${admin ? `<button type="button" class="btn-danger full" data-action="delete">Delete Contractor</button>` : ""}
        </div>
      </article>`;
  }).join("");
}

function openLightbox(images, index, contractorName) {
  if (!images || !images.length) return;
  lightboxState = {
    images: images.slice(),
    index: Math.max(0, Math.min(index, images.length - 1)),
    title: `${contractorName} — Completed Work`
  };
  updateLightboxView();
  document.getElementById("lightboxModal").classList.remove("hidden");
}

function stepLightbox(delta) {
  const total = lightboxState.images.length;
  if (total <= 1) return;
  lightboxState.index = (lightboxState.index + delta + total) % total;
  updateLightboxView();
}

function updateLightboxView() {
  const { images, index, title } = lightboxState;
  const total = images.length;
  document.getElementById("lightboxTitle").textContent = title;
  document.getElementById("lightboxCounter").textContent = `${index + 1} / ${total}`;
  const img = document.getElementById("lightboxImg");
  img.onerror = () => { img.alt = "Image could not be loaded"; };
  img.src = images[index];

  const showArrows = total > 1;
  document.getElementById("lightboxPrevBtn").classList.toggle("hidden", !showArrows);
  document.getElementById("lightboxNextBtn").classList.toggle("hidden", !showArrows);
}

function closeLightbox() {
  document.getElementById("lightboxModal").classList.add("hidden");
  document.getElementById("lightboxImg").src = "";
}

function openContactModal(contractor) {
  activeRequestContractor = contractor;
  document.getElementById("contactContractorTitle").textContent = `Connect with ${contractor.name}`;
  document.getElementById("deskPhoneDisplay").textContent = CONFIG.DESK_PHONE;
  document.getElementById("deskEmailDisplay").textContent = CONFIG.DESK_EMAIL;
  document.getElementById("deskRefDisplay").textContent = `${contractor.name} (${contractor.trade} — ${contractor.city})`;

  const waLink = document.getElementById("whatsappLink");
  if (CONFIG.WHATSAPP_NUMBER) {
    const message = encodeURIComponent(
      `Hi CallACrew, I'd like the contact number for ${contractor.name} (${contractor.trade} in ${contractor.city}).`
    );
    waLink.href = `https://wa.me/${CONFIG.WHATSAPP_NUMBER}?text=${message}`;
    waLink.classList.remove("disabled-link");
    wa.removeAttribute("aria-disabled");
    wa.textContent = "Message CallACrew on WhatsApp";
  } else {
    waLink.href = "#";
    waLink.classList.add("disabled-link");
    wa.setAttribute("aria-disabled", "true");
    wa.textContent = "WhatsApp (Updating soon)";
  }

  // reset request form
  const form = document.getElementById("requestForm");
  if (form) form.reset();
  const status = document.getElementById("requestStatus");
  if (status) status.textContent = "";

  document.getElementById("contactModal").classList.remove("hidden");
}

async function submitRequestForm(event) {
  event.preventDefault();
  if (!activeRequestContractor) return;

  const status = document.getElementById("requestStatus");
  const submitBtn = document.getElementById("requestSubmitBtn");
  status.textContent = "Submitting your request...";
  submitBtn.disabled = true;

  try {
    await apiFetch("/bookings", {
      method: "POST",
      body: JSON.stringify({
        providerId: activeRequestContractor.id,
        providerName: activeRequestContractor.name,
        serviceCategory: activeRequestContractor.trade || activeRequestContractor.category,
        location: activeRequestContractor.city || activeRequestContractor.location,
        customerName: document.getElementById("reqName").value.trim(),
        customerPhone: document.getElementById("reqPhone").value.trim(),
        customerEmail: document.getElementById("reqEmail").value.trim(),
        problemDescription: document.getElementById("reqMessage").value.trim()
      })
    });
    status.textContent = "Booking/request saved. You can also tap WhatsApp below for a faster response.";
    document.getElementById("requestForm").reset();
  } catch (err) {
    status.textContent = err.message || "Could not submit request.";
  } finally {
    submitBtn.disabled = false;
  }
}

function closeContactModal() {
  document.getElementById("contactModal").classList.add("hidden");
  activeRequestContractor = null;
}

function openHelpModal() {
  document.getElementById("helpModal").classList.remove("hidden");
}

function closeHelpModal() {
  document.getElementById("helpModal").classList.add("hidden");
}

async function openMyRequests() {
  const modal = document.getElementById("myRequestsModal");
  const list = document.getElementById("myRequestsList");
  modal.classList.remove("hidden");
  list.innerHTML = `<p class="muted">Loading your requests...</p>`;
  try {
    const data = await apiFetch("/bookings/mine");
    const items = data.bookings || [];
    if (!items.length) {
      list.innerHTML = `<p class="muted">No requests found for this account yet.</p>`;
      return;
    }
    list.innerHTML = items.map(b => `
      <div class="faq-item">
        <div style="display:flex;justify-content:space-between;gap:.75rem;align-items:flex-start;">
          <strong>${escapeHtml(b.providerName || b.serviceCategory || "Service Request")}</strong>
          <span class="count-pill" style="font-size:.72rem;">${escapeHtml(b.status || "pending")}</span>
        </div>
        <p class="muted small" style="margin-top:.35rem;">
          ${escapeHtml(b.serviceCategory || "")} ${b.location ? "• " + escapeHtml(b.location) : ""}<br/>
          ${b.problemDescription ? escapeHtml(b.problemDescription) + "<br/>" : ""}
          <span>${b.createdAt ? escapeHtml(new Date(b.createdAt).toLocaleString()) : ""}</span>
        </p>
      </div>
    `).join("");
  } catch (err) {
    list.innerHTML = `<p class="muted">Could not load requests: ${escapeHtml(err.message)}</p>`;
  }
}

function closeMyRequests() {
  document.getElementById("myRequestsModal").classList.add("hidden");
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(str) {
  // Safe for use inside double-quoted HTML attributes
  return escapeHtml(str).replace(/`/g, "&#96;");
}
