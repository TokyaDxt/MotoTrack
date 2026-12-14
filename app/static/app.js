"use strict";

const state = {
  data: null,
  activePage: "dashboard",
  mode: "Semua",
  period: "7 hari",
  rideSearch: "",
  rideModeFilter: "Semua",
  selectedRideId: null,
  notificationsOpen: false,
  mobileMenuOpen: false,
  elapsedTimerId: null,
  toastTimerId: null,
  geoWatchId: null,
  leafletMap: null,
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatNumber(val, maxDecimals = 1) {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  }).format(Number(val || 0));
}

function formatIdr(val) {
  return `Rp ${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Math.round(Number(val || 0)))}`;
}

function formatShortIdr(amount) {
  const n = Number(amount || 0);
  if (n >= 1_000_000) return { value: formatNumber(n / 1_000_000, 2), unit: "jt" };
  if (n >= 1_000) return { value: formatNumber(n / 1_000, 1), unit: "rb" };
  return { value: formatNumber(n, 0), unit: "Rp" };
}

function formatDuration(mins) {
  const safe = Math.max(0, Math.round(Number(mins || 0)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m} mnt`;
  if (m === 0) return `${h}j`;
  return `${h}j ${m}m`;
}

function formatTimer(totalSecs) {
  const s = Math.max(0, Math.floor(totalSecs));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function formatDateId(dateStr) {
  const parts = String(dateStr || "").split("-");
  if (parts.length !== 3) return dateStr;
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${Number(parts[2])} ${months[Number(parts[1]) - 1] || parts[1]} ${parts[0]}`;
}

function formatRelativeDate(dateIso) {
  const dt = new Date(dateIso);
  if (Number.isNaN(dt.getTime())) return dateIso;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const diffDays = Math.round((today - target) / 86400000);
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  if (diffDays === 0) return `Hari ini, ${hh}:${mm}`;
  if (diffDays === 1) return `Kemarin, ${hh}:${mm}`;
  return `${dt.getDate()} ${months[dt.getMonth()]}, ${hh}:${mm}`;
}

function getInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "MT";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === "function") {
    window.lucide.createIcons();
  }
}

function showToast(message, isError = false) {
  const el = document.getElementById("toast-banner");
  if (!el) return;
  if (state.toastTimerId) clearTimeout(state.toastTimerId);
  el.className = `fixed bottom-6 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2.5 rounded-xl px-4 py-3 text-xs font-bold text-white shadow-xl ${
    isError ? "bg-[#9c2f21]" : "bg-[#183d34]"
  }`;
  el.innerHTML = `
    <span class="grid size-5 place-items-center rounded-full ${isError ? "bg-[#e36b5b]" : "bg-[#54a88a]"}">
      <i data-lucide="${isError ? "alert-circle" : "check"}" class="size-3"></i>
    </span>
    <span>${escapeHtml(message)}</span>
  `;
  el.classList.remove("hidden");
  refreshIcons();
  state.toastTimerId = setTimeout(() => {
    el.classList.add("hidden");
    state.toastTimerId = null;
  }, 3400);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    let msg = "Terjadi kesalahan pada server.";
    try {
      const err = await res.json();
      if (typeof err.detail === "string") msg = err.detail;
      else if (Array.isArray(err.detail) && err.detail[0]?.msg) msg = err.detail[0].msg;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

async function loadAppState() {
  const params = new URLSearchParams({
    mode: state.mode,
    period: state.period,
    search: state.rideSearch,
  });
  state.data = await apiFetch(`/api/state?${params.toString()}`);
  renderApp();
}

function logoHtml() {
  return `
    <div class="flex items-center gap-3">
      <div class="grid size-10 place-items-center rounded-xl bg-[#174d41] text-white shadow-sm">
        <i data-lucide="navigation" class="size-5 rotate-45"></i>
      </div>
      <div>
        <div class="text-[19px] font-extrabold leading-none tracking-[-0.04em] text-[#173b34]">MotoTrack</div>
        <div class="mt-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#8b9894]">Ride smarter</div>
      </div>
    </div>
  `;
}

function renderSidebarInto(el, isMobile) {
  const { profile, maintenance, activeVehicle } = state.data;
  const urgent = maintenance.filter((m) => m.tone !== "green");
  const alertCount = profile.service_reminders_enabled ? urgent.length : 0;
  const urgentSummary = urgent.length
    ? `Selesaikan servis ${urgent[0].name.toLowerCase()} dalam ${Math.max(0, urgent[0].remainingDays)} hari.`
    : `${activeVehicle.name} dalam kondisi prima.`;

  const navItems = [
    { id: "dashboard", label: "Ringkasan", icon: "layout-dashboard" },
    { id: "rides", label: "Perjalanan", icon: "route" },
    { id: "maintenance", label: "Perawatan", icon: "wrench", badge: alertCount > 0 ? alertCount : null },
    { id: "fuel", label: "Bahan bakar", icon: "fuel" },
    { id: "costs", label: "Biaya", icon: "wallet-cards" },
  ];

  el.innerHTML = `
    <div class="flex items-center justify-between px-2">
      <button type="button" data-nav="dashboard" class="text-left">${logoHtml()}</button>
      ${isMobile ? `<button type="button" id="close-mobile-menu" aria-label="Tutup menu" class="grid size-8 place-items-center rounded-lg text-[#68726f] hover:bg-[#eef1ee]"><i data-lucide="x" class="size-5"></i></button>` : ""}
    </div>
    <nav class="mt-10 space-y-1.5">
      <p class="mb-3 px-3 text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#a4aca9]">Menu utama</p>
      ${navItems
        .map(
          (item) => `
          <button
            type="button"
            data-nav="${item.id}"
            class="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold transition ${
              state.activePage === item.id
                ? "bg-[#e6f1ec] text-[#174d41]"
                : "text-[#68726f] hover:bg-[#f1f3f0] hover:text-[#173b34]"
            }"
          >
            <i data-lucide="${item.icon}" class="size-[18px]"></i>
            <span class="flex-1">${item.label}</span>
            ${
              item.badge
                ? `<span class="grid size-5 place-items-center rounded-full bg-[#d9683a] text-[10px] font-bold text-white">${item.badge}</span>`
                : ""
            }
          </button>
        `,
        )
        .join("")}
    </nav>
    <div class="mt-auto">
      <div class="mb-5 rounded-2xl bg-[#173b34] p-4 text-white">
        <div class="mb-4 flex size-9 items-center justify-center rounded-xl bg-white/10">
          <i data-lucide="shield-check" class="size-5 text-[#bfe2d4]"></i>
        </div>
        <p class="text-sm font-bold">Motor sehat, hati tenang.</p>
        <p class="mt-1 text-xs leading-5 text-[#b8cbc5]">${escapeHtml(urgentSummary)}</p>
      </div>
      <button
        type="button"
        data-nav="settings"
        class="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold ${
          state.activePage === "settings" ? "bg-[#e6f1ec] text-[#174d41]" : "text-[#68726f] hover:bg-[#f1f3f0]"
        }"
      >
        <i data-lucide="settings" class="size-[18px]"></i>
        Pengaturan & Garasi
      </button>
      <button
        type="button"
        data-nav="settings"
        class="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-[#f1f3f0]"
      >
        <div class="grid size-9 shrink-0 place-items-center rounded-full bg-[#e9ded2] text-xs font-extrabold text-[#79563d]">
          ${escapeHtml(getInitials(profile.full_name))}
        </div>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-bold text-[#283c36]">${escapeHtml(profile.full_name)}</p>
          <p class="truncate text-[11px] text-[#919a97]">${escapeHtml(profile.email)}</p>
        </div>
        <i data-lucide="more-horizontal" class="size-4 text-[#9aa29f]"></i>
      </button>
    </div>
  `;

  el.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activePage = btn.getAttribute("data-nav");
      state.mobileMenuOpen = false;
      renderApp();
    });
  });

  const closeMobile = el.querySelector("#close-mobile-menu");
  if (closeMobile) {
    closeMobile.addEventListener("click", () => {
      state.mobileMenuOpen = false;
      renderApp();
    });
  }
}

function renderHeader() {
  const { profile, vehicles, activeVehicle, maintenance, activeTrip } = state.data;
  const firstName = profile.full_name.trim().split(/\s+/)[0] || "Pengendara";
  const pageLabels = {
    rides: "Perjalanan",
    maintenance: "Perawatan",
    fuel: "Bahan bakar",
    costs: "Biaya",
    settings: "Pengaturan & Garasi",
  };

  document.getElementById("mobile-logo-btn").innerHTML = logoHtml();
  document.getElementById("header-eyebrow").textContent =
    state.activePage === "dashboard" ? `Selamat datang kembali, ${firstName}` : "MotoTrack / Navigasi";
  document.getElementById("header-title").textContent =
    state.activePage === "dashboard"
      ? `${activeVehicle.name} • ${activeVehicle.plate_number}`
      : pageLabels[state.activePage];

  const switcher = document.getElementById("vehicle-switcher");
  switcher.innerHTML = vehicles
    .map(
      (v) =>
        `<option value="${escapeHtml(v.id)}" ${v.id === activeVehicle.id ? "selected" : ""}>${escapeHtml(v.name)} (${escapeHtml(v.plate_number)})</option>`,
    )
    .join("");

  const urgent = maintenance.filter((m) => m.tone !== "green");
  const alertCount = profile.service_reminders_enabled ? urgent.length : 0;
  document.getElementById("notif-dot").classList.toggle("hidden", alertCount === 0);

  const popover = document.getElementById("notif-popover");
  popover.classList.toggle("hidden", !state.notificationsOpen);
  popover.innerHTML = `
    <p class="text-xs font-extrabold uppercase tracking-wider text-[#8c9692]">Pengingat servis (${escapeHtml(activeVehicle.name)})</p>
    ${
      !profile.service_reminders_enabled
        ? `<p class="mt-2 text-xs text-[#798580]">Notifikasi servis dinonaktifkan di Pengaturan.</p>`
        : urgent.length === 0
          ? `<p class="mt-2 text-xs text-[#278063]">Semua komponen dalam batas aman.</p>`
          : `<ul class="mt-3 space-y-2">${urgent
              .map(
                (item) => `
              <li class="rounded-xl bg-[#fff7eb] px-3 py-2 text-xs text-[#8f4e0e]">
                <p class="font-bold">${escapeHtml(item.name)}</p>
                <p class="mt-0.5 text-[11px]">${
                  item.remainingKm <= 0
                    ? "Melewati batas interval servis"
                    : `Sisa ${formatNumber(item.remainingKm, 0)} km • ${item.remainingDays} hari`
                }</p>
              </li>`,
              )
              .join("")}</ul>`
    }
    <button type="button" id="notif-goto-maint" class="mt-3 w-full rounded-xl bg-[#e6f1ec] py-2 text-xs font-extrabold text-[#174d41] hover:bg-[#d8ebe2]">Buka halaman perawatan</button>
  `;
  const gotoMaint = document.getElementById("notif-goto-maint");
  if (gotoMaint) {
    gotoMaint.addEventListener("click", () => {
      state.notificationsOpen = false;
      state.activePage = "maintenance";
      renderApp();
    });
  }

  const headerBtn = document.getElementById("header-ride-btn");
  const fabBtn = document.getElementById("mobile-fab");
  if (activeTrip) {
    const secs = Math.max(0, Math.floor((Date.now() - activeTrip.started_at_ms) / 1000));
    headerBtn.innerHTML = `<i data-lucide="square" class="size-3.5 fill-current"></i><span>Selesai (<span id="hdr-timer">${formatTimer(secs)}</span>)</span>`;
    fabBtn.innerHTML = `<i data-lucide="square" class="size-5 fill-current"></i>`;
  } else {
    headerBtn.innerHTML = `<i data-lucide="plus" class="size-4"></i><span>Mulai perjalanan</span>`;
    fabBtn.innerHTML = `<i data-lucide="navigation" class="size-5"></i>`;
  }
}

function renderActiveTripBanner() {
  const el = document.getElementById("active-trip-banner");
  const trip = state.data.activeTrip;
  if (!trip) {
    el.className = "hidden";
    el.innerHTML = "";
    if (state.elapsedTimerId) {
      clearInterval(state.elapsedTimerId);
      state.elapsedTimerId = null;
    }
    return;
  }

  const pts = trip.points || [];
  const secs = Math.max(0, Math.floor((Date.now() - trip.started_at_ms) / 1000));
  el.className =
    "mb-6 flex flex-col justify-between gap-3 rounded-2xl border border-[#b9d7cc] bg-[#e9f4ef] px-5 py-4 sm:flex-row sm:items-center";
  el.innerHTML = `
    <div class="flex items-center gap-3">
      <div class="grid size-10 place-items-center rounded-xl bg-[#174d41] text-white">
        <i data-lucide="${trip.mode === "Motor" ? "bike" : "footprints"}" class="size-5"></i>
      </div>
      <div>
        <p class="text-[11px] font-extrabold uppercase tracking-wider text-[#1d755f]">
          Sedang merekam (${escapeHtml(trip.mode)}) • <span id="banner-timer">${formatTimer(secs)}</span> • ${pts.length} titik GPS
        </p>
        <p class="text-sm font-extrabold text-[#173b34]">${escapeHtml(trip.route_name)}</p>
      </div>
    </div>
    <div class="flex flex-wrap gap-2">
      <button type="button" id="trip-sim-gps" class="rounded-xl border border-[#a9cfc1] bg-white px-3 py-2 text-xs font-bold text-[#1d755f] hover:bg-[#f2f8f5]">+ Titik GPS</button>
      <button type="button" id="trip-cancel-btn" class="rounded-xl border border-[#c7dbd3] bg-white px-3.5 py-2 text-xs font-bold text-[#566963] hover:bg-[#f4f7f5]">Batalkan</button>
      <button type="button" id="trip-finish-btn" class="rounded-xl bg-[#174d41] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#103e34]">Selesai & simpan</button>
    </div>
  `;

  if (state.elapsedTimerId) clearInterval(state.elapsedTimerId);
  state.elapsedTimerId = setInterval(() => {
    if (!state.data?.activeTrip) return;
    const elapsed = Math.max(0, Math.floor((Date.now() - state.data.activeTrip.started_at_ms) / 1000));
    const bTimer = document.getElementById("banner-timer");
    const hTimer = document.getElementById("hdr-timer");
    if (bTimer) bTimer.textContent = formatTimer(elapsed);
    if (hTimer) hTimer.textContent = formatTimer(elapsed);
  }, 1000);

  document.getElementById("trip-sim-gps").addEventListener("click", async () => {
    try {
      const existing = state.data.activeTrip.points || [];
      const base = existing.length ? existing[existing.length - 1] : [-6.2088, 106.8456];
      const nextLat = Number((base[0] + 0.0042).toFixed(6));
      const nextLng = Number((base[1] + 0.0036).toFixed(6));
      const resp = await apiFetch("/api/active-trip/point", {
        method: "POST",
        body: JSON.stringify({ lat: nextLat, lng: nextLng }),
      });
      await loadAppState();
      showToast(`Titik GPS tercatat (${resp.point_count} titik • ${resp.distance_km} km)`);
    } catch (e) {
      showToast(e.message, true);
    }
  });

  document.getElementById("trip-cancel-btn").addEventListener("click", async () => {
    stopGeoWatch();
    await apiFetch("/api/active-trip/cancel", { method: "POST" });
    await loadAppState();
    showToast("Perekaman perjalanan dibatalkan");
  });

  document.getElementById("trip-finish-btn").addEventListener("click", () => {
    openActionModal("ride", { completingActiveTrip: true });
  });
}

function statCardHtml({ icon, iconClass, label, value, unit = "", detail }) {
  return `
    <div class="rounded-[20px] border border-[#e4e8e4] bg-white p-5 shadow-[0_1px_2px_rgba(24,48,40,0.03)]">
      <div class="flex items-start justify-between">
        <div>
          <p class="text-xs font-bold uppercase tracking-[0.08em] text-[#8e9995]">${escapeHtml(label)}</p>
          <p class="mt-3 text-[30px] font-extrabold leading-none tracking-[-0.045em] text-[#183a33]">
            ${escapeHtml(value)} ${unit ? `<span class="text-sm font-bold tracking-normal text-[#7f8c88]">${escapeHtml(unit)}</span>` : ""}
          </p>
        </div>
        <div class="grid size-10 place-items-center rounded-xl ${iconClass}">
          <i data-lucide="${icon}" class="size-5"></i>
        </div>
      </div>
      <div class="mt-4 flex items-center gap-1.5 text-xs font-medium text-[#7d8985]">
        <i data-lucide="trending-up" class="size-3.5 shrink-0 text-[#2c9473]"></i>
        <span class="truncate">${escapeHtml(detail)}</span>
      </div>
    </div>
  `;
}

function toneClasses(tone) {
  if (tone === "red") {
    return { badge: "bg-[#fde8e4] text-[#b83b28]", text: "text-[#b83b28]", bar: "bg-[#d14d38]" };
  }
  if (tone === "amber") {
    return { badge: "bg-[#fff0dc] text-[#b86613]", text: "text-[#b86613]", bar: "bg-[#df8a31]" };
  }
  return { badge: "bg-[#e8f4ef] text-[#24765f]", text: "text-[#278063]", bar: "bg-[#3c9879]" };
}

function maintIconName(iconKey) {
  if (iconKey === "oil") return "droplets";
  if (iconKey === "brake") return "activity";
  return "zap";
}

function mountLeafletMap(ride) {
  const container = document.getElementById("leaflet-route-map");
  if (!container) return;

  if (state.leafletMap) {
    state.leafletMap.remove();
    state.leafletMap = null;
  }

  const pts = ride?.route_points || [];
  if (!window.L || !pts.length) {
    container.innerHTML = `
      <div class="map-grid flex h-full w-full items-center justify-center bg-[#eef1eb] p-6 text-center">
        <div class="rounded-2xl bg-white/90 px-5 py-4 shadow-xs">
          <p class="text-sm font-extrabold text-[#183a33]">${ride ? escapeHtml(ride.name) : "Belum ada rute pada filter ini"}</p>
          <p class="mt-1 text-xs text-[#7d8985]">${ride ? "Rute ini belum memiliki koordinat GPS." : "Ubah filter atau mulai perjalanan baru."}</p>
        </div>
      </div>
    `;
    return;
  }

  const map = window.L.map(container, { zoomControl: true, attributionControl: false });
  state.leafletMap = map;

  window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
  }).addTo(map);

  const color = ride.mode === "Motor" ? "#1b7961" : "#b86b12";
  const line = window.L.polyline(pts, { color, weight: 5, opacity: 0.9 }).addTo(map);

  window.L.circleMarker(pts[0], {
    radius: 7,
    color,
    fillColor: "#ffffff",
    fillOpacity: 1,
    weight: 3,
  })
    .bindPopup("Titik awal")
    .addTo(map);

  window.L.circleMarker(pts[pts.length - 1], {
    radius: 8,
    color: "#ffffff",
    fillColor: "#d9683a",
    fillOpacity: 1,
    weight: 3,
  })
    .bindPopup("Titik akhir")
    .addTo(map);

  map.fitBounds(line.getBounds(), { padding: [36, 36] });
}

function renderDashboard(main) {
  const { activeVehicle, filteredRides, dashboardStats, chartBuckets, maintenance, fuelMetrics } =
    state.data;
  const selectedRide =
    filteredRides.find((r) => r.id === state.selectedRideId) || filteredRides[0] || null;
  const recent = filteredRides.slice(0, 3);
  const avgSpeedLatest =
    selectedRide && selectedRide.duration_minutes > 0
      ? selectedRide.distance_km / (selectedRide.duration_minutes / 60)
      : 0;

  main.innerHTML = `
    <div class="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <div class="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#258269]">
          <i data-lucide="sparkles" class="size-3.5"></i>
          Ringkasan aktivitas
        </div>
        <h1 class="mt-2 text-[30px] font-extrabold leading-tight tracking-[-0.045em] text-[#173b34] sm:text-[36px]">
          ${state.period === "7 hari" ? "Perjalananmu minggu ini" : "Perjalananmu 30 hari ini"}
        </h1>
        <p class="mt-2 text-sm text-[#7f8b87]">Pantau mobilitas, GPS rute, dan kondisi kendaraan dalam satu tempat.</p>
      </div>
      <div class="flex gap-2">
        <div class="flex rounded-xl border border-[#dfe4e0] bg-white p-1">
          ${["Semua", "Motor", "Jalan kaki"]
            .map(
              (m) => `
            <button type="button" data-filter-mode="${m}" class="rounded-lg px-3 py-2 text-[11px] font-bold transition ${
              state.mode === m ? "bg-[#e4f0eb] text-[#175e4e]" : "text-[#87918d] hover:text-[#355048]"
            }">${m}</button>
          `,
            )
            .join("")}
        </div>
        <button type="button" id="toggle-period-btn" class="flex items-center gap-2 rounded-xl border border-[#dfe4e0] bg-white px-3 text-[11px] font-bold text-[#5f6e69] hover:border-[#b7c8c1]">
          <span>${state.period}</span>
          <i data-lucide="chevron-down" class="size-3.5"></i>
        </button>
      </div>
    </div>

    <div class="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      ${statCardHtml({ icon: "route", iconClass: "bg-[#e7f3ee] text-[#21745e]", label: "Total jarak", value: formatNumber(dashboardStats.totalDistanceKm, 1), unit: "km", detail: `Filter: ${state.mode} (${state.period})` })}
      ${statCardHtml({ icon: "clock-3", iconClass: "bg-[#fff2e1] text-[#a86724]", label: "Waktu bergerak", value: formatDuration(dashboardStats.totalDurationMinutes), detail: `${dashboardStats.sessionCount} sesi perjalanan` })}
      ${statCardHtml({ icon: "gauge", iconClass: "bg-[#e9eef7] text-[#486b9b]", label: "Rata-rata", value: formatNumber(dashboardStats.averageSpeedKmh, 1), unit: "km/j", detail: selectedRide ? `Maks. rute ${formatNumber(selectedRide.max_speed_kmh, 0)} km/j` : "Belum ada sesi" })}
      ${statCardHtml({ icon: "circle-gauge", iconClass: "bg-[#f3e9ee] text-[#9a5570]", label: "Odometer", value: formatNumber(activeVehicle.odometer_km, 0), unit: "km", detail: activeVehicle.name })}
    </div>

    <div class="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(330px,0.8fr)]">
      <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-5 shadow-[0_1px_2px_rgba(24,48,40,0.03)] sm:p-6">
        <div class="mb-5 flex items-center justify-between">
          <div>
            <h2 class="text-base font-extrabold tracking-[-0.02em] text-[#183a33]">Peta rute perjalanan</h2>
            <p class="mt-1 text-xs text-[#8c9692]">${selectedRide ? `${escapeHtml(selectedRide.name)} • ${formatRelativeDate(selectedRide.date_iso)}` : "Belum ada perjalanan tercatat"}</p>
          </div>
          <button type="button" data-goto="rides" class="flex items-center gap-1.5 text-xs font-bold text-[#1d755f] hover:underline">
            Detail rute <i data-lucide="navigation" class="size-3.5"></i>
          </button>
        </div>
        <div class="relative h-[260px] overflow-hidden rounded-[18px] bg-[#eef1eb]">
          <div id="leaflet-route-map" class="h-full w-full"></div>
          ${
            selectedRide
              ? `
              <div class="pointer-events-none absolute bottom-3 right-3 z-[400] rounded-xl bg-[#173b34]/95 px-3.5 py-2.5 text-white shadow-lg">
                <p class="text-[10px] text-[#b9cec7]">Kecepatan rata-rata</p>
                <p class="mt-0.5 text-base font-extrabold">${formatNumber(avgSpeedLatest, 1)} <span class="text-[10px] font-semibold">km/j</span></p>
              </div>
            `
              : ""
          }
        </div>
        <div class="mt-5 grid grid-cols-3 divide-x divide-[#e8ebe8]">
          <div class="px-3 first:pl-0">
            <p class="text-[10px] font-bold uppercase tracking-wide text-[#929c98]">Jarak</p>
            <p class="mt-1.5 text-sm font-extrabold text-[#29433c]">${selectedRide ? `${formatNumber(selectedRide.distance_km, 1)} km` : "—"}</p>
          </div>
          <div class="px-3">
            <p class="text-[10px] font-bold uppercase tracking-wide text-[#929c98]">Durasi</p>
            <p class="mt-1.5 text-sm font-extrabold text-[#29433c]">${selectedRide ? `${selectedRide.duration_minutes} mnt` : "—"}</p>
          </div>
          <div class="px-3">
            <p class="text-[10px] font-bold uppercase tracking-wide text-[#929c98]">Kecepatan maks.</p>
            <p class="mt-1.5 text-sm font-extrabold text-[#29433c]">${selectedRide ? `${formatNumber(selectedRide.max_speed_kmh, 0)} km/j` : "—"}</p>
          </div>
        </div>
      </section>

      <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-5 shadow-[0_1px_2px_rgba(24,48,40,0.03)]">
        <div class="flex items-start justify-between">
          <div>
            <h2 class="text-base font-extrabold tracking-[-0.02em] text-[#183a33]">Kesehatan kendaraan</h2>
            <p class="mt-1 text-xs text-[#8c9692]">${escapeHtml(activeVehicle.name)} • ${escapeHtml(activeVehicle.plate_number)}</p>
          </div>
          <button type="button" data-goto="maintenance" class="text-xs font-bold text-[#1d755f] hover:underline">Lihat detail</button>
        </div>
        <div class="mt-5 space-y-4">
          ${maintenance
            .map((item) => {
              const tc = toneClasses(item.tone);
              const kmTxt = item.remainingKm <= 0 ? `Lewat ${formatNumber(Math.abs(item.remainingKm), 0)} km` : `Sisa ${formatNumber(item.remainingKm, 0)} km`;
              const dayTxt = item.remainingDays <= 0 ? `lewat ${Math.abs(item.remainingDays)} hari` : `${item.remainingDays} hari`;
              return `
                <div>
                  <div class="mb-2.5 flex items-center gap-3">
                    <div class="grid size-9 place-items-center rounded-xl ${tc.badge}">
                      <i data-lucide="${maintIconName(item.icon_key)}" class="size-[17px]"></i>
                    </div>
                    <div class="min-w-0 flex-1">
                      <div class="flex items-center justify-between gap-2">
                        <p class="text-sm font-bold text-[#2b403a]">${escapeHtml(item.name)}</p>
                        <p class="text-[10px] font-extrabold ${tc.text}">${escapeHtml(item.stateLabel)}</p>
                      </div>
                      <p class="mt-0.5 text-[11px] text-[#909a96]">${kmTxt} • ${dayTxt}</p>
                    </div>
                  </div>
                  <div class="ml-12 h-1.5 overflow-hidden rounded-full bg-[#edf0ed]">
                    <div style="width:${item.progressPercent}%" class="h-full rounded-full ${tc.bar}"></div>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
        <button type="button" id="dash-service-btn" class="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-[#dfe5e1] py-3 text-xs font-extrabold text-[#315149] transition hover:border-[#b9d2c9] hover:bg-[#f2f7f5]">
          <i data-lucide="wrench" class="size-4"></i>
          Catat servis selesai
        </button>
      </section>
    </div>

    <div class="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
      <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-5 shadow-[0_1px_2px_rgba(24,48,40,0.03)] sm:p-6">
        <div class="flex items-start justify-between">
          <div>
            <h2 class="text-base font-extrabold tracking-[-0.02em] text-[#183a33]">Tren jarak tempuh</h2>
            <p class="mt-1 text-xs text-[#8c9692]">${state.period === "7 hari" ? "Total perjalanan per hari" : "Agregat 5 harian (30 hari terakhir)"}</p>
          </div>
          <div class="flex items-center gap-2 text-[11px] font-bold text-[#648078]">
            <span class="size-2 rounded-full bg-[#26775f]"></span>
            ${state.period}
          </div>
        </div>
        <div class="mt-7 flex h-[150px] items-end gap-3 sm:gap-5">
          ${chartBuckets
            .map(
              (b) => `
              <div class="group flex h-full flex-1 flex-col justify-end">
                <div class="relative w-full rounded-t-lg transition-all group-hover:bg-[#226e59] ${
                  b.isHighlighted ? "bg-[#d96f40]" : "bg-[#b9d6cb]"
                }" style="height:${b.heightPercent}%">
                  <span class="absolute -top-6 left-1/2 hidden whitespace-nowrap -translate-x-1/2 text-[10px] font-bold text-[#52645e] group-hover:block">
                    ${formatNumber(b.distanceKm, 1)} km
                  </span>
                </div>
                <span class="mt-2.5 text-center text-[10px] font-bold text-[#929c98]">${escapeHtml(b.label)}</span>
              </div>
            `,
            )
            .join("")}
        </div>
      </section>

      <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-5 shadow-[0_1px_2px_rgba(24,48,40,0.03)] sm:p-6">
        <div class="flex items-start justify-between">
          <div>
            <h2 class="text-base font-extrabold tracking-[-0.02em] text-[#183a33]">Aktivitas terbaru</h2>
            <p class="mt-1 text-xs text-[#8c9692]">Klik rute untuk melihat di peta</p>
          </div>
          <button type="button" data-goto="rides" class="text-xs font-bold text-[#1d755f] hover:underline">Lihat semua</button>
        </div>
        ${
          recent.length === 0
            ? `<p class="py-10 text-center text-xs text-[#8c9692]">Tidak ada aktivitas pada filter ${state.mode} (${state.period}).</p>`
            : `<div class="mt-4 divide-y divide-[#edf0ed]">${recent
                .map(
                  (r) => `
                  <button type="button" data-select-ride="${escapeHtml(r.id)}" class="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left transition hover:bg-[#fafbf9] ${
                    selectedRide && selectedRide.id === r.id ? "bg-[#f3f8f6]" : ""
                  }">
                    <div class="grid size-10 place-items-center rounded-xl ${
                      r.mode === "Motor" ? "bg-[#e8f5f0] text-[#13795b]" : "bg-[#fff3df] text-[#b86b12]"
                    }">
                      <i data-lucide="${r.mode === "Motor" ? "bike" : "footprints"}" class="size-[18px]"></i>
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-sm font-bold text-[#2b403a]">${escapeHtml(r.name)}</p>
                      <p class="mt-0.5 text-[11px] text-[#929c98]">${formatRelativeDate(r.date_iso)}</p>
                    </div>
                    <div class="text-right">
                      <p class="text-xs font-extrabold text-[#344a44]">${formatNumber(r.distance_km, 1)} km</p>
                      <p class="mt-0.5 text-[10px] text-[#929c98]">${r.duration_minutes} mnt</p>
                    </div>
                  </button>
                `,
                )
                .join("")}</div>`
        }
      </section>
    </div>

    <section class="mt-5 flex flex-col items-start justify-between gap-5 rounded-[22px] bg-[#173b34] p-6 text-white sm:flex-row sm:items-center">
      <div class="flex items-start gap-4">
        <div class="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/10">
          <i data-lucide="fuel" class="size-5 text-[#c8e3d8]"></i>
        </div>
        <div>
          <p class="text-sm font-extrabold">Efisiensi bahan bakar 30 hari (${escapeHtml(activeVehicle.name)})</p>
          <p class="mt-1 text-xs leading-5 text-[#b8cec6]">
            Konsumsi rata-rata ${fuelMetrics.averageKmPerLiter > 0 ? `${formatNumber(fuelMetrics.averageKmPerLiter, 1)} km/L` : "—"} • Biaya ${fuelMetrics.costPerKmIdr > 0 ? `${formatIdr(fuelMetrics.costPerKmIdr)} per km` : "belum cukup data"}
          </p>
        </div>
      </div>
      <button type="button" id="dash-fuel-btn" class="flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-xs font-extrabold text-[#174d41] hover:bg-[#eef5f2]">
        <i data-lucide="plus" class="size-4"></i>
        Catat isi BBM
      </button>
    </section>
  `;

  main.querySelectorAll("[data-filter-mode]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.mode = btn.getAttribute("data-filter-mode");
      await loadAppState();
    });
  });

  document.getElementById("toggle-period-btn").addEventListener("click", async () => {
    state.period = state.period === "7 hari" ? "30 hari" : "7 hari";
    await loadAppState();
  });

  main.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activePage = btn.getAttribute("data-goto");
      renderApp();
    });
  });

  main.querySelectorAll("[data-select-ride]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedRideId = btn.getAttribute("data-select-ride");
      renderApp();
    });
  });

  document.getElementById("dash-service-btn").addEventListener("click", () => openActionModal("service"));
  document.getElementById("dash-fuel-btn").addEventListener("click", () => openActionModal("fuel"));

  mountLeafletMap(selectedRide);
}

function renderFeaturePage(main) {
  const {
    profile,
    vehicles,
    activeVehicle,
    rides,
    monthlyStats,
    maintenance,
    fuelLogs,
    fuelMetrics,
    costSummary,
  } = state.data;

  const pageMeta = {
    rides: { eyebrow: "Riwayat mobilitas", title: "Perjalanan", desc: "Semua rute GPS dan moda perjalanan tercatat.", btn: "Mulai perjalanan", icon: "navigation" },
    maintenance: { eyebrow: "Kesehatan kendaraan", title: "Perawatan", desc: `Pantau komponen ${activeVehicle.name} (${activeVehicle.plate_number}).`, btn: "Catat servis", icon: "wrench" },
    fuel: { eyebrow: "Efisiensi kendaraan", title: "Bahan bakar", desc: `Riwayat pengisian & efisiensi BBM ${activeVehicle.name}.`, btn: "Catat isi BBM", icon: "fuel" },
    costs: { eyebrow: "Operasional kendaraan", title: "Biaya", desc: "Rangkuman pengeluaran BBM dan perawatan.", btn: "Unduh laporan CSV", icon: "receipt-text" },
    settings: { eyebrow: "Preferensi & garasi", title: "Pengaturan & Garasi", desc: "Kelola profil, multi-kendaraan, dan notifikasi MotoTrack.", btn: "Simpan perubahan", icon: "check" },
  }[state.activePage];

  let bodyHtml = "";

  if (state.activePage === "rides") {
    const q = state.rideSearch.trim().toLowerCase();
    const list = rides.filter((r) => {
      if (state.rideModeFilter !== "Semua" && r.mode !== state.rideModeFilter) return false;
      if (q && !`${r.name} ${r.mode} ${r.notes || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });

    bodyHtml = `
      <div class="mt-7 space-y-5">
        <div class="grid gap-4 sm:grid-cols-3">
          ${statCardHtml({ icon: "route", iconClass: "bg-[#e7f3ee] text-[#21745e]", label: "Total 30 hari", value: formatNumber(monthlyStats.totalDistanceKm, 1), unit: "km", detail: `${monthlyStats.sessionCount} sesi perjalanan` })}
          ${statCardHtml({ icon: "bike", iconClass: "bg-[#fff2e1] text-[#a86724]", label: "Dengan motor", value: formatNumber(monthlyStats.motorDistanceKm, 1), unit: "km", detail: `${monthlyStats.motorSessions} sesi berkendara` })}
          ${statCardHtml({ icon: "footprints", iconClass: "bg-[#e9eef7] text-[#486b9b]", label: "Jalan kaki", value: formatNumber(monthlyStats.walkDistanceKm, 1), unit: "km", detail: `${monthlyStats.walkSessions} sesi berjalan` })}
        </div>
        <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-5 sm:p-6">
          <div class="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div class="flex flex-wrap items-center gap-3">
              <h2 class="text-base font-extrabold text-[#183a33]">Semua perjalanan</h2>
              <div class="flex rounded-xl border border-[#dfe4e0] bg-[#f7f8f5] p-0.5">
                ${["Semua", "Motor", "Jalan kaki"]
                  .map(
                    (m) =>
                      `<button type="button" data-ride-mode="${m}" class="rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                        state.rideModeFilter === m ? "bg-white text-[#175e4e] shadow-xs" : "text-[#87918d]"
                      }">${m}</button>`,
                  )
                  .join("")}
              </div>
            </div>
            <div class="flex items-center gap-2 rounded-xl border border-[#dfe4e0] px-3 py-2">
              <i data-lucide="search" class="size-4 text-[#8c9692]"></i>
              <input id="ride-search-input" value="${escapeHtml(state.rideSearch)}" placeholder="Cari rute..." class="w-40 bg-transparent text-xs outline-none" />
            </div>
          </div>
          ${
            list.length === 0
              ? `<p class="py-12 text-center text-xs text-[#8c9692]">Tidak ada perjalanan ditemukan.</p>`
              : `<div class="mt-4 divide-y divide-[#edf0ed]">${list
                  .map(
                    (r) => `
                  <button type="button" data-detail-kind="ride" data-detail-id="${escapeHtml(r.id)}" class="flex w-full items-center gap-3 rounded-xl px-2 py-4 text-left hover:bg-[#fafbf9]">
                    <div class="grid size-10 shrink-0 place-items-center rounded-xl ${
                      r.mode === "Motor" ? "bg-[#e8f5f0] text-[#13795b]" : "bg-[#fff3df] text-[#b86b12]"
                    }">
                      <i data-lucide="${r.mode === "Motor" ? "bike" : "footprints"}" class="size-[18px]"></i>
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-sm font-bold text-[#2b403a]">${escapeHtml(r.name)}</p>
                      <p class="mt-0.5 text-[11px] text-[#929c98]">${formatRelativeDate(r.date_iso)} • ${r.duration_minutes} mnt</p>
                    </div>
                    <p class="text-xs font-extrabold text-[#344a44]">${formatNumber(r.distance_km, 1)} km</p>
                    <i data-lucide="chevron-right" class="size-4 text-[#98a19e]"></i>
                  </button>`,
                  )
                  .join("")}</div>`
          }
        </section>
      </div>
    `;
  } else if (state.activePage === "maintenance") {
    bodyHtml = `
      <div class="mt-7 grid gap-5 lg:grid-cols-3">
        ${maintenance
          .map((item) => {
            const tc = toneClasses(item.tone);
            const kmTxt = item.remainingKm <= 0 ? `Lewat ${formatNumber(Math.abs(item.remainingKm), 0)} km` : `Sisa ${formatNumber(item.remainingKm, 0)} km`;
            return `
            <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-6">
              <div class="grid size-11 place-items-center rounded-2xl ${tc.badge}">
                <i data-lucide="${maintIconName(item.icon_key)}" class="size-5"></i>
              </div>
              <div class="mt-5 flex items-center justify-between">
                <h2 class="font-extrabold text-[#203f37]">${escapeHtml(item.name)}</h2>
                <span class="text-[10px] font-extrabold ${tc.text}">${escapeHtml(item.stateLabel)}</span>
              </div>
              <p class="mt-2 text-xs text-[#87938e]">${kmTxt} • ${item.remainingDays} hari (interval ${formatNumber(item.interval_km, 0)} km)</p>
              <div class="mt-5 h-2 overflow-hidden rounded-full bg-[#edf0ed]">
                <div style="width:${item.progressPercent}%" class="h-full rounded-full ${tc.bar}"></div>
              </div>
              <p class="mt-4 text-[11px] leading-5 text-[#8a9591]">Servis terakhir: ${formatDateId(item.last_service_date)} (${formatNumber(item.last_service_odometer, 0)} km)</p>
              <button type="button" data-service-comp="${escapeHtml(item.id)}" class="mt-4 w-full rounded-xl border border-[#dfe5e1] py-2.5 text-xs font-extrabold text-[#315149] hover:bg-[#f2f7f5]">Catat servis</button>
            </section>`;
          })
          .join("")}
      </div>
    `;
  } else if (state.activePage === "fuel") {
    bodyHtml = `
      <div class="mt-7 grid gap-5 lg:grid-cols-[1fr_1.5fr]">
        <section class="rounded-[22px] bg-[#173b34] p-6 text-white">
          <i data-lucide="fuel" class="size-6 text-[#abd4c5]"></i>
          <p class="mt-8 text-xs font-bold uppercase tracking-wider text-[#a9c4bb]">Efisiensi rata-rata</p>
          <p class="mt-2 text-4xl font-extrabold tracking-[-0.05em]">${fuelMetrics.averageKmPerLiter > 0 ? formatNumber(fuelMetrics.averageKmPerLiter, 1) : "—"} <span class="text-base">km/L</span></p>
          <div class="mt-8 grid grid-cols-2 gap-4 border-t border-white/10 pt-5">
            <div><p class="text-[10px] text-[#a9c4bb]">30 hari terakhir</p><p class="mt-1 text-sm font-extrabold">${formatIdr(fuelMetrics.monthlyCostIdr)}</p></div>
            <div><p class="text-[10px] text-[#a9c4bb]">Biaya per km</p><p class="mt-1 text-sm font-extrabold">${fuelMetrics.costPerKmIdr > 0 ? formatIdr(fuelMetrics.costPerKmIdr) : "—"}</p></div>
          </div>
        </section>
        <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-6">
          <h2 class="text-base font-extrabold text-[#183a33]">Riwayat pengisian</h2>
          ${
            fuelLogs.length === 0
              ? `<p class="py-10 text-center text-xs text-[#8c9692]">Belum ada catatan pengisian BBM.</p>`
              : `<div class="mt-4 divide-y divide-[#edf0ed]">${fuelLogs
                  .map(
                    (f) => `
                  <button type="button" data-detail-kind="fuel" data-detail-id="${escapeHtml(f.id)}" class="grid w-full grid-cols-[1.4fr_.7fr_1fr] items-center rounded-xl px-2 py-4 text-left hover:bg-[#fafbf9]">
                    <div>
                      <p class="text-sm font-bold text-[#31483f]">${formatDateId(f.date)}</p>
                      <p class="mt-1 text-[10px] text-[#919b97]">${formatNumber(f.odometer_km, 0)} km${f.station ? ` • ${escapeHtml(f.station)}` : ""}</p>
                    </div>
                    <p class="text-xs font-bold text-[#6f7c77]">${formatNumber(f.liters, 2)} L</p>
                    <p class="text-right text-xs font-extrabold text-[#31483f]">${formatIdr(f.total_cost_idr)}</p>
                  </button>`,
                  )
                  .join("")}</div>`
          }
        </section>
      </div>
    `;
  } else if (state.activePage === "costs") {
    const tShort = formatShortIdr(costSummary.totalMonthlyIdr);
    const fShort = formatShortIdr(costSummary.fuelMonthlyIdr);
    const sShort = formatShortIdr(costSummary.serviceMonthlyIdr);
    const deltaTxt =
      costSummary.deltaPercentFromPrevMonth === null
        ? "Periode 30 hari berjalan"
        : `${costSummary.deltaPercentFromPrevMonth > 0 ? "+" : ""}${costSummary.deltaPercentFromPrevMonth}% dari 30 hari sebelumnya`;

    bodyHtml = `
      <div class="mt-7 space-y-5">
        <div class="grid gap-4 sm:grid-cols-3">
          ${statCardHtml({ icon: "wallet-cards", iconClass: "bg-[#e7f3ee] text-[#21745e]", label: "Total 30 hari", value: tShort.value, unit: tShort.unit, detail: deltaTxt })}
          ${statCardHtml({ icon: "fuel", iconClass: "bg-[#fff2e1] text-[#a86724]", label: "Bahan bakar", value: fShort.value, unit: fShort.unit, detail: `${costSummary.fuelPercent}% total biaya` })}
          ${statCardHtml({ icon: "wrench", iconClass: "bg-[#f3e9ee] text-[#9a5570]", label: "Perawatan", value: sShort.value, unit: sShort.unit, detail: `${costSummary.servicePercent}% total biaya` })}
        </div>
        <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-6">
          <h2 class="text-base font-extrabold text-[#183a33]">Rincian pengeluaran</h2>
          <div class="mt-5 flex h-4 overflow-hidden rounded-full bg-[#edf0ed]">
            <div style="width:${costSummary.fuelPercent}%" class="h-full bg-[#2b8068]"></div>
            <div style="width:${costSummary.servicePercent}%" class="h-full bg-[#d98a3e]"></div>
          </div>
          <div class="mt-4 flex flex-wrap gap-5 text-xs font-bold text-[#6f7c77]">
            <span class="flex items-center gap-2"><span class="size-2 rounded-full bg-[#2b8068]"></span>BBM ${formatIdr(costSummary.fuelMonthlyIdr)}</span>
            <span class="flex items-center gap-2"><span class="size-2 rounded-full bg-[#d98a3e]"></span>Servis ${formatIdr(costSummary.serviceMonthlyIdr)}</span>
          </div>
        </section>
        <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-6">
          <h2 class="text-base font-extrabold text-[#183a33]">Riwayat transaksi</h2>
          ${
            costSummary.recentExpenses.length === 0
              ? `<p class="py-8 text-center text-xs text-[#8c9692]">Belum ada transaksi biaya.</p>`
              : `<div class="mt-4 divide-y divide-[#edf0ed]">${costSummary.recentExpenses
                  .map(
                    (e) => `
                  <button type="button" data-detail-kind="${escapeHtml(e.kind)}" data-detail-id="${escapeHtml(e.id)}" class="flex w-full items-center justify-between gap-4 rounded-xl px-2 py-3.5 text-left hover:bg-[#fafbf9]">
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-sm font-bold text-[#2b403a]">${escapeHtml(e.title)}</p>
                      <p class="mt-0.5 truncate text-[11px] text-[#929c98]">${formatDateId(e.date)} • ${escapeHtml(e.subtitle)}</p>
                    </div>
                    <p class="text-xs font-extrabold text-[#31483f]">${formatIdr(e.amountIdr)}</p>
                  </button>`,
                  )
                  .join("")}</div>`
          }
        </section>
      </div>
    `;
  } else if (state.activePage === "settings") {
    bodyHtml = `
      <div class="mt-7 grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-6">
          <h2 class="text-base font-extrabold text-[#183a33]">Profil & kendaraan aktif</h2>
          <div class="mt-5 grid gap-4 sm:grid-cols-2">
            <label class="block">
              <span class="mb-1.5 block text-xs font-bold text-[#53635e]">Nama lengkap</span>
              <input id="set-name" value="${escapeHtml(profile.full_name)}" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-3 text-sm font-semibold text-[#29423b] outline-none focus:border-[#32836c]" />
            </label>
            <label class="block">
              <span class="mb-1.5 block text-xs font-bold text-[#53635e]">Email</span>
              <input id="set-email" type="email" value="${escapeHtml(profile.email)}" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-3 text-sm font-semibold text-[#29423b] outline-none focus:border-[#32836c]" />
            </label>
            <label class="block">
              <span class="mb-1.5 block text-xs font-bold text-[#53635e]">Nama kendaraan aktif</span>
              <input id="set-veh-name" value="${escapeHtml(activeVehicle.name)}" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-3 text-sm font-semibold text-[#29423b] outline-none focus:border-[#32836c]" />
            </label>
            <label class="block">
              <span class="mb-1.5 block text-xs font-bold text-[#53635e]">Nomor polisi</span>
              <input id="set-plate" value="${escapeHtml(activeVehicle.plate_number)}" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-3 text-sm font-semibold text-[#29423b] outline-none focus:border-[#32836c]" />
            </label>
            <label class="block sm:col-span-2">
              <span class="mb-1.5 block text-xs font-bold text-[#53635e]">Odometer saat ini (km)</span>
              <input id="set-odo" value="${formatNumber(activeVehicle.odometer_km, 0)}" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-3 text-sm font-semibold text-[#29423b] outline-none focus:border-[#32836c]" />
            </label>
          </div>
          <div class="mt-6 flex items-center justify-between border-t border-[#edf0ed] pt-5">
            <div>
              <p class="text-sm font-bold text-[#31483f]">Notifikasi servis</p>
              <p class="mt-1 text-xs text-[#8b9692]">Tampilkan pengingat jika komponen mendekati jadwal servis</p>
            </div>
            <button id="toggle-reminders-btn" type="button" role="switch" aria-checked="${profile.service_reminders_enabled}" class="relative h-7 w-12 rounded-full transition-colors ${
              profile.service_reminders_enabled ? "bg-[#27775f]" : "bg-[#cfd6d3]"
            }">
              <span class="absolute top-1 size-5 rounded-full bg-white transition-all ${
                profile.service_reminders_enabled ? "right-1" : "left-1"
              }"></span>
            </button>
          </div>
          <div class="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0ed] pt-5">
            <button id="reset-demo-btn" type="button" class="flex items-center gap-2 rounded-xl border border-[#dfe5e1] px-4 py-2.5 text-xs font-extrabold text-[#5b6a65] hover:bg-[#f2f7f5]">
              <i data-lucide="rotate-ccw" class="size-3.5"></i> Reset data demo
            </button>
            <button id="save-settings-btn" type="button" class="flex items-center gap-2 rounded-xl bg-[#174d41] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#103e34]">
              <i data-lucide="check" class="size-4"></i> Simpan perubahan
            </button>
          </div>
        </section>

        <section class="rounded-[22px] border border-[#e4e8e4] bg-white p-6">
          <div class="flex items-center justify-between">
            <h2 class="text-base font-extrabold text-[#183a33]">Garasi Multi-Kendaraan</h2>
            <button id="add-vehicle-btn" type="button" class="flex items-center gap-1.5 rounded-xl bg-[#e6f1ec] px-3 py-2 text-xs font-extrabold text-[#174d41] hover:bg-[#d8ebe2]">
              <i data-lucide="plus" class="size-3.5"></i> Tambah motor
            </button>
          </div>
          <div class="mt-4 space-y-3">
            ${vehicles
              .map(
                (v) => `
                <div class="flex items-center justify-between rounded-2xl border p-4 ${
                  v.id === activeVehicle.id ? "border-[#24765f] bg-[#f2f8f5]" : "border-[#e4e8e4]"
                }">
                  <div>
                    <p class="text-sm font-extrabold text-[#183a33]">${escapeHtml(v.name)}</p>
                    <p class="mt-0.5 text-xs text-[#798580]">${escapeHtml(v.plate_number)} • ${formatNumber(v.odometer_km, 0)} km</p>
                  </div>
                  <div class="flex items-center gap-2">
                    ${
                      v.id === activeVehicle.id
                        ? `<span class="rounded-lg bg-[#174d41] px-2.5 py-1 text-[10px] font-bold text-white">Aktif</span>`
                        : `<button type="button" data-activate-veh="${escapeHtml(v.id)}" class="rounded-lg border border-[#cfd8d4] px-2.5 py-1 text-[11px] font-bold text-[#315149] hover:bg-white">Pilih</button>`
                    }
                    ${
                      vehicles.length > 1
                        ? `<button type="button" data-delete-veh="${escapeHtml(v.id)}" aria-label="Hapus ${escapeHtml(v.name)}" class="grid size-7 place-items-center rounded-lg text-[#b83b28] hover:bg-[#fde8e4]"><i data-lucide="trash-2" class="size-3.5"></i></button>`
                        : ""
                    }
                  </div>
                </div>
              `,
              )
              .join("")}
          </div>
        </section>
      </div>
    `;
  }

  main.innerHTML = `
    <button id="back-dashboard-btn" type="button" class="mb-5 flex items-center gap-2 text-xs font-bold text-[#71807b] hover:text-[#174d41]">
      <i data-lucide="chevron-left" class="size-4"></i> Kembali ke ringkasan
    </button>
    <div class="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
      <div>
        <p class="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#258269]">${pageMeta.eyebrow}</p>
        <h1 class="mt-2 text-[34px] font-extrabold tracking-[-0.045em] text-[#173b34]">${pageMeta.title}</h1>
        <p class="mt-1 text-sm text-[#7f8b87]">${escapeHtml(pageMeta.desc)}</p>
      </div>
      <button id="page-primary-btn" type="button" class="flex items-center justify-center gap-2 rounded-xl bg-[#174d41] px-4 py-3 text-xs font-extrabold text-white hover:bg-[#103e34]">
        <i data-lucide="${pageMeta.icon}" class="size-4"></i> ${pageMeta.btn}
      </button>
    </div>
    ${bodyHtml}
  `;

  document.getElementById("back-dashboard-btn").addEventListener("click", () => {
    state.activePage = "dashboard";
    renderApp();
  });

  document.getElementById("page-primary-btn").addEventListener("click", () => {
    if (state.activePage === "rides") openActionModal("ride");
    else if (state.activePage === "maintenance") openActionModal("service");
    else if (state.activePage === "fuel") openActionModal("fuel");
    else if (state.activePage === "costs") {
      window.location.href = "/api/costs/export.csv";
      showToast("Mengunduh laporan biaya CSV");
    } else if (state.activePage === "settings") {
      saveSettingsForm();
    }
  });

  main.querySelectorAll("[data-ride-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.rideModeFilter = btn.getAttribute("data-ride-mode");
      renderApp();
    });
  });

  const searchEl = document.getElementById("ride-search-input");
  if (searchEl) {
    searchEl.addEventListener("input", (e) => {
      state.rideSearch = e.target.value;
      renderFeaturePage(main);
      refreshIcons();
      const refocused = document.getElementById("ride-search-input");
      if (refocused) {
        refocused.focus();
        refocused.setSelectionRange(refocused.value.length, refocused.value.length);
      }
    });
  }

  main.querySelectorAll("[data-service-comp]").forEach((btn) => {
    btn.addEventListener("click", () =>
      openActionModal("service", { componentId: btn.getAttribute("data-service-comp") }),
    );
  });

  main.querySelectorAll("[data-detail-kind]").forEach((btn) => {
    btn.addEventListener("click", () => {
      openDetailModal(btn.getAttribute("data-detail-kind"), btn.getAttribute("data-detail-id"));
    });
  });

  const toggleBtn = document.getElementById("toggle-reminders-btn");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", async () => {
      try {
        const res = await apiFetch("/api/profile/toggle-reminders", { method: "POST" });
        await loadAppState();
        showToast(res.service_reminders_enabled ? "Notifikasi servis diaktifkan" : "Notifikasi servis dinonaktifkan");
      } catch (e) {
        showToast(e.message, true);
      }
    });
  }

  const saveBtn = document.getElementById("save-settings-btn");
  if (saveBtn) saveBtn.addEventListener("click", saveSettingsForm);

  const resetBtn = document.getElementById("reset-demo-btn");
  if (resetBtn) {
    resetBtn.addEventListener("click", async () => {
      await apiFetch("/api/reset-demo", { method: "POST" });
      await loadAppState();
      showToast("Data demo berhasil dipulihkan");
    });
  }

  const addVehBtn = document.getElementById("add-vehicle-btn");
  if (addVehBtn) addVehBtn.addEventListener("click", () => openActionModal("vehicle"));

  main.querySelectorAll("[data-activate-veh]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await apiFetch(`/api/vehicles/${btn.getAttribute("data-activate-veh")}/select`, {
        method: "PATCH",
      });
      state.selectedRideId = null;
      await loadAppState();
      showToast("Kendaraan aktif diperbarui");
    });
  });

  main.querySelectorAll("[data-delete-veh]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await apiFetch(`/api/vehicles/${btn.getAttribute("data-delete-veh")}`, {
          method: "DELETE",
        });
        await loadAppState();
        showToast("Kendaraan dihapus dari garasi");
      } catch (e) {
        showToast(e.message, true);
      }
    });
  });
}

async function saveSettingsForm() {
  try {
    await apiFetch("/api/profile", {
      method: "PUT",
      body: JSON.stringify({
        full_name: document.getElementById("set-name").value,
        email: document.getElementById("set-email").value,
        vehicle_name: document.getElementById("set-veh-name").value,
        plate_number: document.getElementById("set-plate").value,
        odometer_km: document.getElementById("set-odo").value,
      }),
    });
    await loadAppState();
    showToast("Pengaturan profil & kendaraan disimpan");
  } catch (e) {
    showToast(e.message, true);
  }
}

function stopGeoWatch() {
  if (state.geoWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(state.geoWatchId);
    state.geoWatchId = null;
  }
}

function startGeoWatch() {
  if (!navigator.geolocation) return;
  stopGeoWatch();
  state.geoWatchId = navigator.geolocation.watchPosition(
    async (pos) => {
      try {
        await apiFetch("/api/active-trip/point", {
          method: "POST",
          body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        });
        await loadAppState();
      } catch {}
    },
    () => {},
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
  );
}

function closeModal() {
  document.getElementById("modal-root").innerHTML = "";
}

function openActionModal(type, opts = {}) {
  const { activeVehicle, maintenance, activeTrip } = state.data;
  const completing = Boolean(opts.completingActiveTrip);
  const root = document.getElementById("modal-root");
  let selectedMode = activeTrip?.mode || "Motor";
  let rideFlow = "manual";

  const renderModal = () => {
    const titleMap = {
      ride: completing ? "Simpan rekaman perjalanan" : "Siap mulai berkendara?",
      fuel: "Tambah pengisian BBM",
      service: "Catat servis selesai",
      vehicle: "Tambah kendaraan baru",
    };

    root.innerHTML = `
      <div id="modal-overlay" class="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-[#10251f]/45 p-4 backdrop-blur-[3px]">
        <form id="modal-form" role="dialog" aria-modal="true" class="w-full max-w-[480px] rounded-[26px] bg-white p-6 shadow-[0_24px_70px_rgba(15,42,34,0.22)]">
          <div class="flex items-start justify-between">
            <div class="grid size-11 place-items-center rounded-2xl bg-[#e7f2ed] text-[#176c57]">
              <i data-lucide="${type === "fuel" ? "fuel" : type === "service" ? "wrench" : type === "vehicle" ? "bike" : "navigation"}" class="size-5"></i>
            </div>
            <button type="button" id="modal-close-btn" aria-label="Tutup" class="grid size-9 place-items-center rounded-xl text-[#78847f] hover:bg-[#f0f2ef]">
              <i data-lucide="x" class="size-5"></i>
            </button>
          </div>
          <h2 class="mt-4 text-2xl font-extrabold tracking-[-0.04em] text-[#173b34]">${titleMap[type]}</h2>
          <p id="modal-err" class="mt-2 hidden rounded-xl bg-[#fde8e4] px-3 py-2 text-xs font-semibold text-[#b83b28]"></p>
          <div id="modal-fields" class="mt-5 space-y-3"></div>
          <button type="submit" class="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#174d41] py-3.5 text-sm font-extrabold text-white hover:bg-[#103e34]">
            ${type === "ride" && rideFlow === "live" && !completing ? "Mulai GPS & Timer" : "Simpan"}
          </button>
        </form>
      </div>
    `;

    const fields = document.getElementById("modal-fields");
    if (type === "ride") {
      const elapsedMins =
        completing && activeTrip
          ? Math.max(1, Math.round((Date.now() - activeTrip.started_at_ms) / 60000))
          : "";
      fields.innerHTML = `
        ${
          !completing
            ? `<div class="grid grid-cols-2 rounded-xl border border-[#dfe4e0] bg-[#f7f8f5] p-1">
                <button type="button" data-rflow="manual" class="rounded-lg py-2 text-xs font-bold ${rideFlow === "manual" ? "bg-white text-[#174d41] shadow-xs" : "text-[#78847f]"}">Catat selesai</button>
                <button type="button" data-rflow="live" class="rounded-lg py-2 text-xs font-bold ${rideFlow === "live" ? "bg-white text-[#174d41] shadow-xs" : "text-[#78847f]"}">Rekam GPS langsung</button>
              </div>`
            : ""
        }
        <div class="grid grid-cols-2 gap-3">
          <button type="button" data-rmode="Motor" class="rounded-2xl p-4 text-left ${selectedMode === "Motor" ? "border-2 border-[#24765f] bg-[#f1f8f5]" : "border border-[#e1e5e2]"}">
            <i data-lucide="bike" class="size-5 text-[#24765f]"></i>
            <p class="mt-2 text-sm font-extrabold text-[#24463d]">${escapeHtml(activeVehicle.name)}</p>
            <p class="text-[11px] text-[#83908b]">${formatNumber(activeVehicle.odometer_km, 0)} km</p>
          </button>
          <button type="button" data-rmode="Jalan kaki" class="rounded-2xl p-4 text-left ${selectedMode === "Jalan kaki" ? "border-2 border-[#b86b12] bg-[#fff8ee]" : "border border-[#e1e5e2]"}">
            <i data-lucide="footprints" class="size-5 text-[#a06a30]"></i>
            <p class="mt-2 text-sm font-extrabold text-[#44534f]">Jalan kaki</p>
            <p class="text-[11px] text-[#83908b]">Tanpa kendaraan</p>
          </button>
        </div>
        <label class="block">
          <span class="mb-1 block text-xs font-bold text-[#53635e]">Nama rute</span>
          <input id="f-route-name" value="${completing && activeTrip ? escapeHtml(activeTrip.route_name) : ""}" placeholder="Misal: Kampus ke Rumah" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold outline-none focus:border-[#32836c]" />
        </label>
        ${
          rideFlow === "manual" || completing
            ? `<div class="grid grid-cols-3 gap-3">
                <label><span class="mb-1 block text-xs font-bold text-[#53635e]">Jarak (km)</span><input id="f-dist" placeholder="12,5" class="w-full rounded-xl border border-[#dfe4e0] px-3 py-2.5 text-sm font-semibold" /></label>
                <label><span class="mb-1 block text-xs font-bold text-[#53635e]">Durasi (mnt)</span><input id="f-dur" value="${elapsedMins}" placeholder="25" class="w-full rounded-xl border border-[#dfe4e0] px-3 py-2.5 text-sm font-semibold" /></label>
                <label><span class="mb-1 block text-xs font-bold text-[#53635e]">Maks (km/j)</span><input id="f-spd" value="${selectedMode === "Motor" ? "48" : "6"}" class="w-full rounded-xl border border-[#dfe4e0] px-3 py-2.5 text-sm font-semibold" /></label>
              </div>`
            : ""
        }
      `;
    } else if (type === "fuel") {
      fields.innerHTML = `
        <label class="block"><span class="mb-1 block text-xs font-bold text-[#53635e]">Odometer saat ini (km)</span><input id="f-odo" value="${formatNumber(activeVehicle.odometer_km, 0)}" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold" /></label>
        <div class="grid grid-cols-2 gap-3">
          <label><span class="mb-1 block text-xs font-bold text-[#53635e]">Volume (liter)</span><input id="f-liters" value="4,2" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold" /></label>
          <label><span class="mb-1 block text-xs font-bold text-[#53635e]">Total biaya (Rp)</span><input id="f-cost" value="54.600" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold" /></label>
        </div>
        <label class="block"><span class="mb-1 block text-xs font-bold text-[#53635e]">SPBU (opsional)</span><input id="f-station" placeholder="Pertamina Jl. Sudirman" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold" /></label>
      `;
    } else if (type === "service") {
      fields.innerHTML = `
        <label class="block">
          <span class="mb-1 block text-xs font-bold text-[#53635e]">Komponen</span>
          <select id="f-comp" class="w-full rounded-xl border border-[#dfe4e0] bg-white px-4 py-2.5 text-sm font-semibold">
            ${maintenance.map((m) => `<option value="${escapeHtml(m.id)}" ${m.id === opts.componentId ? "selected" : ""}>${escapeHtml(m.name)}</option>`).join("")}
          </select>
        </label>
        <div class="grid grid-cols-2 gap-3">
          <label><span class="mb-1 block text-xs font-bold text-[#53635e]">Odometer (km)</span><input id="f-odo" value="${formatNumber(activeVehicle.odometer_km, 0)}" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold" /></label>
          <label><span class="mb-1 block text-xs font-bold text-[#53635e]">Total biaya (Rp)</span><input id="f-cost" value="85.000" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold" /></label>
        </div>
        <label class="block"><span class="mb-1 block text-xs font-bold text-[#53635e]">Catatan (opsional)</span><input id="f-notes" placeholder="Ganti oli / bersihkan CVT" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold" /></label>
      `;
    } else if (type === "vehicle") {
      fields.innerHTML = `
        <label class="block"><span class="mb-1 block text-xs font-bold text-[#53635e]">Nama motor</span><input id="v-name" placeholder="Misal: Honda PCX 160" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold" /></label>
        <div class="grid grid-cols-2 gap-3">
          <label><span class="mb-1 block text-xs font-bold text-[#53635e]">Nomor polisi</span><input id="v-plate" placeholder="B 1234 XYZ" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold" /></label>
          <label><span class="mb-1 block text-xs font-bold text-[#53635e]">Odometer awal (km)</span><input id="v-odo" value="0" class="w-full rounded-xl border border-[#dfe4e0] px-4 py-2.5 text-sm font-semibold" /></label>
        </div>
      `;
    }

    refreshIcons();

    document.getElementById("modal-overlay").addEventListener("mousedown", (e) => {
      if (e.target.id === "modal-overlay") closeModal();
    });
    document.getElementById("modal-close-btn").addEventListener("click", closeModal);

    root.querySelectorAll("[data-rflow]").forEach((b) =>
      b.addEventListener("click", () => {
        rideFlow = b.getAttribute("data-rflow");
        renderModal();
      }),
    );
    root.querySelectorAll("[data-rmode]").forEach((b) =>
      b.addEventListener("click", () => {
        selectedMode = b.getAttribute("data-rmode");
        renderModal();
      }),
    );

    document.getElementById("modal-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const errBox = document.getElementById("modal-err");
      errBox.classList.add("hidden");
      try {
        if (type === "ride") {
          const rName = document.getElementById("f-route-name").value;
          if (rideFlow === "live" && !completing) {
            await apiFetch("/api/active-trip/start", {
              method: "POST",
              body: JSON.stringify({ mode: selectedMode, route_name: rName }),
            });
            startGeoWatch();
            closeModal();
            await loadAppState();
            showToast("Perekaman GPS dimulai");
            return;
          }
          const payload = {
            mode: selectedMode,
            name: rName,
            distance_km: document.getElementById("f-dist").value,
            duration_minutes: document.getElementById("f-dur").value,
            max_speed_kmh: document.getElementById("f-spd").value,
          };
          if (completing) {
            stopGeoWatch();
            await apiFetch("/api/active-trip/finish", { method: "POST", body: JSON.stringify(payload) });
          } else {
            await apiFetch("/api/rides", { method: "POST", body: JSON.stringify(payload) });
          }
          closeModal();
          await loadAppState();
          showToast("Perjalanan berhasil disimpan");
        } else if (type === "fuel") {
          await apiFetch("/api/fuel", {
            method: "POST",
            body: JSON.stringify({
              odometer_km: document.getElementById("f-odo").value,
              liters: document.getElementById("f-liters").value,
              total_cost_idr: document.getElementById("f-cost").value,
              station: document.getElementById("f-station").value || null,
            }),
          });
          closeModal();
          await loadAppState();
          showToast("Pengisian BBM disimpan");
        } else if (type === "service") {
          await apiFetch("/api/service", {
            method: "POST",
            body: JSON.stringify({
              component_id: document.getElementById("f-comp").value,
              odometer_km: document.getElementById("f-odo").value,
              total_cost_idr: document.getElementById("f-cost").value,
              notes: document.getElementById("f-notes").value || null,
            }),
          });
          closeModal();
          await loadAppState();
          showToast("Servis komponen berhasil dicatat");
        } else if (type === "vehicle") {
          await apiFetch("/api/vehicles", {
            method: "POST",
            body: JSON.stringify({
              name: document.getElementById("v-name").value,
              plate_number: document.getElementById("v-plate").value,
              odometer_km: document.getElementById("v-odo").value,
            }),
          });
          closeModal();
          await loadAppState();
          showToast("Kendaraan baru ditambahkan dan diaktifkan");
        }
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove("hidden");
      }
    });
  };

  renderModal();
}

function openDetailModal(kind, id) {
  const { rides, fuelLogs, serviceLogs } = state.data;
  const item =
    kind === "ride"
      ? rides.find((r) => r.id === id)
      : kind === "fuel"
        ? fuelLogs.find((f) => f.id === id)
        : serviceLogs.find((s) => s.id === id);
  if (!item) return;

  const root = document.getElementById("modal-root");
  const title =
    kind === "ride" ? item.name : kind === "fuel" ? formatDateId(item.date) : `Servis ${item.component_name}`;
  const summary =
    kind === "ride"
      ? `${formatNumber(item.distance_km, 1)} km • ${item.duration_minutes} mnt • Maks ${formatNumber(item.max_speed_kmh, 0)} km/j`
      : kind === "fuel"
        ? `${formatNumber(item.liters, 2)} L • ${formatNumber(item.odometer_km, 0)} km • ${formatIdr(item.total_cost_idr)}`
        : `${formatNumber(item.odometer_km, 0)} km • ${formatIdr(item.total_cost_idr)}`;

  root.innerHTML = `
    <div id="detail-overlay" class="fixed inset-0 z-50 grid place-items-center bg-[#10251f]/45 p-4 backdrop-blur-[3px]">
      <div role="dialog" aria-modal="true" class="w-full max-w-[420px] rounded-[26px] bg-white p-6 shadow-2xl">
        <h2 class="text-xl font-extrabold text-[#173b34]">${escapeHtml(title)}</h2>
        <p class="mt-2 text-sm text-[#53635e]">${escapeHtml(summary)}</p>
        ${item.notes ? `<p class="mt-3 rounded-xl bg-[#f7f8f5] p-3 text-xs text-[#53635e]">${escapeHtml(item.notes)}</p>` : ""}
        <div class="mt-6 flex gap-3">
          <button id="detail-del-btn" type="button" class="rounded-xl border border-[#f2d0ca] bg-[#fdf2f0] px-4 py-2.5 text-xs font-extrabold text-[#b83b28]">Hapus</button>
          <button id="detail-close-btn" type="button" class="flex-1 rounded-xl bg-[#174d41] py-2.5 text-xs font-extrabold text-white">Tutup</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById("detail-overlay").addEventListener("mousedown", (e) => {
    if (e.target.id === "detail-overlay") closeModal();
  });
  document.getElementById("detail-close-btn").addEventListener("click", closeModal);
  document.getElementById("detail-del-btn").addEventListener("click", async () => {
    const endpoint =
      kind === "ride" ? `/api/rides/${id}` : kind === "fuel" ? `/api/fuel/${id}` : `/api/service/${id}`;
    await apiFetch(endpoint, { method: "DELETE" });
    closeModal();
    await loadAppState();
    showToast("Catatan berhasil dihapus");
  });
}

function renderApp() {
  if (!state.data) return;
  renderSidebarInto(document.getElementById("desktop-sidebar"), false);
  const mobSide = document.getElementById("mobile-sidebar");
  const mobBackdrop = document.getElementById("mobile-backdrop");
  mobSide.classList.toggle("hidden", !state.mobileMenuOpen);
  mobSide.classList.toggle("flex", state.mobileMenuOpen);
  mobBackdrop.classList.toggle("hidden", !state.mobileMenuOpen);
  renderSidebarInto(mobSide, true);

  renderHeader();
  renderActiveTripBanner();

  const main = document.getElementById("main-content");
  if (state.activePage === "dashboard") renderDashboard(main);
  else renderFeaturePage(main);

  refreshIcons();
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("mobile-menu-btn").addEventListener("click", () => {
    state.mobileMenuOpen = true;
    renderApp();
  });
  document.getElementById("mobile-backdrop").addEventListener("click", () => {
    state.mobileMenuOpen = false;
    renderApp();
  });
  document.getElementById("mobile-logo-btn").addEventListener("click", () => {
    state.activePage = "dashboard";
    renderApp();
  });
  document.getElementById("notif-btn").addEventListener("click", () => {
    state.notificationsOpen = !state.notificationsOpen;
    renderApp();
  });
  document.getElementById("vehicle-switcher").addEventListener("change", async (e) => {
    await apiFetch(`/api/vehicles/${e.target.value}/select`, { method: "PATCH" });
    state.selectedRideId = null;
    await loadAppState();
    showToast("Kendaraan aktif diganti");
  });

  const handleRideTrigger = () => {
    if (state.data?.activeTrip) openActionModal("ride", { completingActiveTrip: true });
    else openActionModal("ride");
  };
  document.getElementById("header-ride-btn").addEventListener("click", handleRideTrigger);
  document.getElementById("mobile-fab").addEventListener("click", handleRideTrigger);

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeModal();
      state.mobileMenuOpen = false;
      state.notificationsOpen = false;
      renderApp();
    }
  });

  loadAppState().catch((err) => showToast(err.message, true));
});
