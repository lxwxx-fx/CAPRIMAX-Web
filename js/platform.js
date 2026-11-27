/**
 * CAPRIMAX - Monitoreo Caprino de Precisión
 * Platform Controller & Caprine Management Engine
 * Real user dataset management (0 phantom data / Clean Slate)
 */

document.addEventListener('DOMContentLoaded', () => {
  restoreSession();

  // The dashboard is private: without a session every record would be stored
  // under the GUEST key and would disappear as soon as the user signs in.
  if (!hasSession()) {
    window.location.replace('login.html');
    return;
  }

  CaprimaxPlatform.init().catch(err => {
    console.error('[CAPRIMAX] Error al iniciar la plataforma:', err);
  });
});

/**
 * Rehydrate the session stored by the login screen.
 */
function restoreSession() {
  const fb = window.CaprimaxFirebase;
  if (!fb || fb.currentUser) return;
  const savedUser = localStorage.getItem('caprimax_active_user');
  if (!savedUser) return;
  try {
    fb.currentUser = JSON.parse(savedUser);
  } catch (e) {}
}

/**
 * Adopt the Firebase Auth user when the local session was cleared but the
 * SDK still holds a valid login. Without this the data would be written
 * under the GUEST key even though the user is authenticated.
 */
function adoptAuthUser() {
  const fb = window.CaprimaxFirebase;
  if (!fb || !fb.auth || !fb.auth.currentUser || fb.currentUser) return;
  const u = fb.auth.currentUser;
  fb.setCurrentUser({
    uid: u.uid,
    email: u.email,
    name: (u.email || 'Usuario Caprimax').split('@')[0],
    company: 'Explotación Caprina',
    role: 'Administrador de Hato'
  });
}

/**
 * Whether there is an active session. Checked synchronously on purpose: the
 * dashboard must never paint before the guard decides, and waiting for the
 * Firebase SDK to restore its own login would delay the redirect by seconds.
 */
function hasSession() {
  if (localStorage.getItem('caprimax_active_user')) return true;

  const fb = window.CaprimaxFirebase;
  if (fb && fb.auth && fb.auth.currentUser) {
    adoptAuthUser();
    return true;
  }
  return false;
}

const CAPRI_ICONS = {
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/>',
  calendar: '<rect height="18" rx="2" ry="2" width="18" x="3" y="4"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/>',
  monitor: '<rect height="14" rx="2" ry="2" width="20" x="2" y="3"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
  branch: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
  droplet: '<path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  package: '<line x1="16.5" x2="7.5" y1="9.4" y2="4.21"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" x2="12" y1="22.08" y2="12"/>',
  dollar: '<line x1="18" x2="18" y1="20" y2="10"/><line x1="12" x2="12" y1="20" y2="4"/><line x1="6" x2="6" y1="20" y2="14"/>',
  arrowRight: '<line x1="5" x2="19" y1="12" y2="12"/><polyline points="12 5 19 12 12 19"/>'
};

function capriIcon(name, size) {
  const body = CAPRI_ICONS[name];
  if (!body) return '';
  const px = size || 16;
  return '<svg aria-hidden="true" fill="none" height="' + px + '" stroke="currentColor" stroke-linecap="round" '
    + 'stroke-linejoin="round" stroke-width="2" style="vertical-align:-0.14em;flex:none;" viewBox="0 0 24 24" width="'
    + px + '">' + body + '</svg>';
}

/**
 * Format an amount in Peruvian soles (S/). The dashboard used to mix USD and $,
 * which no longer matched the client's currency.
 */
function pen(value) {
  const n = Number(value) || 0;
  const abs = Math.abs(n).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (n < 0 ? '-S/ ' : 'S/ ') + abs;
}

/**
 * Precio por litro de leche usado hasta que el usuario lo cambie. Se edita
 * desde la tarjeta "Ingreso Leche / Cabeza / Mes" y queda guardado por usuario.
 */
const DEFAULT_MILK_PRICE = 1.30;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Firestore layout — every dataset lives in its own collection under
 * users/{uid}/, so records are individual documents instead of one big blob.
 */
const CLOUD_COLLECTIONS = {
  animals: 'animals',
  repro: 'reproduction',
  embryo: 'embryos',
  milk: 'milk',
  health: 'health',
  inventory: 'inventory',
  finance: 'finance'
};

/** Dataset key → array property on CaprimaxPlatform */
const COLLECTION_FIELDS = {
  animals: 'animals',
  repro: 'reproLogs',
  embryo: 'embryoLogs',
  milk: 'milkLogs',
  health: 'healthLogs',
  inventory: 'inventoryLogs',
  finance: 'financeLogs'
};

/** Dataset key → localStorage key used as offline cache */
const CACHE_KEYS = {
  animals: 'caprimax_animals',
  repro: 'caprimax_repro',
  embryo: 'caprimax_embryo',
  milk: 'caprimax_milk',
  health: 'caprimax_health',
  inventory: 'caprimax_inventory',
  finance: 'caprimax_finance'
};
const GESTATION_DAYS = 150;   // Servicio IA → parto
const LACTATION_DAYS = 300;   // Parto → secado

/** "1 cabra" / "3 cabras" */
function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

/** "2026-11-19" → "2026-11" (empty when the date is invalid) */
function monthOf(dateStr) {
  const m = /^(\d{4})-(\d{2})/.exec(String(dateStr || ''));
  return m ? `${m[1]}-${m[2]}` : '';
}

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Local calendar date as YYYY-MM-DD. toISOString() converts to UTC, so in Peru
 * (GMT-5) any record saved after 19:00 was dated as tomorrow.
 */
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const CaprimaxPlatform = {
  activeView: 'dashboard',
  animals: [],
  reproLogs: [],
  embryoLogs: [],
  milkLogs: [],
  healthLogs: [],
  inventoryLogs: [],
  financeLogs: [],

  // Cloud sync state
  cloudReady: false,
  remoteSnapshots: {},
  pushTimers: {},
  milkPrice: null,
  priceTimer: null,
  localEdits: false,

  init: async function () {
    console.log("🐐 [CAPRIMAX Engine] Initializing Real Caprine Management Modules...");

    this.updateUserUI();

    // Paint immediately from the offline copy, then reconcile with Firestore.
    // This keeps the dashboard usable even when the cloud is slow or offline.
    this.loadFromLocalCache();

    this.initNavigation();
    this.initRealtimeTelemetry();
    this.renderActiveView();
    this.initFormHandlers();
    this.initMilkPriceInput();

    await this.syncFromCloud();
  },

  /**
   * Read every dataset from Firestore and repaint. Never blocks the first paint:
   * if the backend does not answer, the local copy stays on screen.
   */
  syncFromCloud: async function () {
    const fb = window.CaprimaxFirebase;
    const canUseCloud = !!(fb && fb.isLiveFirebaseAvailable && fb.firestore && fb.currentUser && fb.currentUser.uid);
    if (!canUseCloud) return false;

    const timeout = new Promise(resolve => setTimeout(() => resolve('timeout'), 8000));

    try {
      const result = await Promise.race([this.loadFromCloud(), timeout]);

      if (result === 'timeout') {
        // Firestore queues writes offline, so we can still persist from now on
        this.cloudReady = true;
        console.warn('[Firestore] Lectura lenta: se mantiene la copia local mientras responde la nube.');
        return false;
      }

      this.renderActiveView();
      this.refreshMilkPriceInput();
      return true;
    } catch (err) {
      console.warn('[Firestore] No se pudo leer la nube; se mantiene la copia local:', err);
      return false;
    }
  },

  /**
   * Return storage key prefixed with current user's UID to isolate user data
   */
  getUserKey: function (keyPrefix) {
    const user = (window.CaprimaxFirebase && window.CaprimaxFirebase.currentUser) ? window.CaprimaxFirebase.currentUser : null;
    const uid = user ? user.uid : 'GUEST';
    return `${keyPrefix}_${uid}`;
  },

  /**
   * Render User Header & Profile Info
   */
  updateUserUI: function () {
    const user = (window.CaprimaxFirebase && window.CaprimaxFirebase.currentUser) ? window.CaprimaxFirebase.currentUser : {
      name: 'Usuario Caprimax',
      company: 'Explotación Caprina',
      email: 'usuario@caprimax.com'
    };

    const nameEl = document.getElementById('userDisplayName');
    const roleEl = document.getElementById('userCompanyRole');
    const avatarEl = document.getElementById('userAvatarInitials');

    if (nameEl) nameEl.textContent = user.name || user.email;
    if (roleEl) roleEl.textContent = user.company || 'Explotación Caprina';

    if (avatarEl) {
      const nameParts = (user.name || user.email).split(' ');
      let initials = 'CP';
      if (nameParts.length >= 2 && nameParts[0] && nameParts[1]) {
        initials = (nameParts[0][0] + nameParts[1][0]).toUpperCase();
      } else if (nameParts[0]) {
        initials = nameParts[0].substring(0, 2).toUpperCase();
      }
      avatarEl.textContent = initials;
    }

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.onclick = () => {
        if (window.CaprimaxFirebase) {
          window.CaprimaxFirebase.logout();
        } else {
          window.location.href = 'login.html';
        }
      };
    }
  },

  /**
   * Replace the in-memory array with the cloud copy. If the user already saved
   * something while the read was in flight, merge instead of discarding it.
   */
  applyCloudItems: function (name, items) {
    if (!this.localEdits) {
      this[COLLECTION_FIELDS[name]] = items;
      return;
    }

    const local = this[COLLECTION_FIELDS[name]];
    const localIds = new Set(local.map(item => item.id).filter(Boolean));
    this[COLLECTION_FIELDS[name]] = local.concat(items.filter(item => !localIds.has(item.id)));
  },

  loadFromLocalCache: function () {
    Object.keys(CACHE_KEYS).forEach(name => {
      let parsed = [];
      try {
        parsed = JSON.parse(localStorage.getItem(this.getUserKey(CACHE_KEYS[name])) || '[]');
      } catch (e) {
        parsed = [];
      }
      this[COLLECTION_FIELDS[name]] = Array.isArray(parsed) ? parsed : [];
    });
  },

  loadFromCloud: async function () {
    const fb = window.CaprimaxFirebase;
    const uid = fb.currentUser.uid;
    const base = fb.firestore.collection('users').doc(uid);
    const names = Object.keys(CLOUD_COLLECTIONS);

    const snapshots = await Promise.all(
      names.map(name => base.collection(CLOUD_COLLECTIONS[name]).get())
    );

    names.forEach((name, index) => {
      const items = snapshots[index].docs.map(doc => Object.assign({ id: doc.id }, doc.data()));
      this.applyCloudItems(name, items);
      this.remoteSnapshots[name] = new Map(
        items.map(item => [item.id, JSON.stringify(this.stripId(item))])
      );
    });

    try {
      const prefs = await base.collection('settings').doc('preferences').get();
      if (prefs.exists && typeof prefs.data().milkPrice === 'number') {
        this.milkPrice = prefs.data().milkPrice;
      }
    } catch (err) {
      console.warn('[Firestore] No se pudieron leer las preferencias:', err);
    }

    this.cloudReady = true;
    await this.migrateLocalCache(uid);
  },

  /**
   * First run on this browser: if the account has nothing in Firestore yet,
   * upload whatever was stored locally so no data is lost in the switch.
   */
  migrateLocalCache: async function (uid) {
    const flag = `caprimax_cloud_migrated_${uid}`;
    if (localStorage.getItem(flag)) return;

    const names = Object.keys(CLOUD_COLLECTIONS);
    const cloudHasData = names.some(name => this[COLLECTION_FIELDS[name]].length > 0);

    if (cloudHasData) {
      localStorage.setItem(flag, '1');
      return;
    }

    this.loadFromLocalCache();
    const pending = names.filter(name => this[COLLECTION_FIELDS[name]].length > 0);

    const localPrice = parseFloat(localStorage.getItem(this.getUserKey('caprimax_milk_price')));
    const hasLocalPrice = isFinite(localPrice) && localPrice >= 0;
    if (hasLocalPrice) this.milkPrice = localPrice;

    if (pending.length === 0 && !hasLocalPrice) {
      localStorage.setItem(flag, '1');
      return;
    }

    for (const name of pending) {
      await this.pushCollection(name);
    }
    if (hasLocalPrice) await this.pushPreferences();

    localStorage.setItem(flag, '1');
    if (pending.length > 0) {
      this.showToast('Los datos guardados en este navegador se sincronizaron con la nube.', 'success');
    }
  },

  /**
   * Persist one dataset: local cache immediately, Firestore right after.
   */
  saveCollection: function (name) {
    this.localEdits = true;
    this.writeLocalCache(name);
    if (this.cloudReady) this.queuePush(name);
  },

  writeLocalCache: function (name) {
    localStorage.setItem(
      this.getUserKey(CACHE_KEYS[name]),
      JSON.stringify(this[COLLECTION_FIELDS[name]])
    );
  },

  queuePush: function (name) {
    clearTimeout(this.pushTimers[name]);
    this.pushTimers[name] = setTimeout(() => {
      this.pushCollection(name).catch(err => {
        console.error('[Firestore] Error al sincronizar ' + name, err);
        this.showToast('No se pudo sincronizar con la nube. El cambio quedó guardado en este navegador.', 'error');
      });
    }, 250);
  },

  /**
   * Diff the in-memory array against the last known cloud state and write only
   * what actually changed (new, edited and removed records).
   */
  pushCollection: async function (name) {
    const fb = window.CaprimaxFirebase;
    if (!fb || !fb.firestore || !fb.currentUser) return;

    const col = fb.firestore
      .collection('users').doc(fb.currentUser.uid)
      .collection(CLOUD_COLLECTIONS[name]);

    const items = this[COLLECTION_FIELDS[name]];
    const previous = this.remoteSnapshots[name] || new Map();
    const next = new Map();
    const ops = [];

    items.forEach(item => {
      const payload = this.stripId(item);
      const json = JSON.stringify(payload);

      if (!item.id) {
        const ref = col.doc();
        item.id = ref.id;
        next.set(ref.id, json);
        ops.push({ ref: ref, data: payload });
      } else {
        next.set(item.id, json);
        if (previous.get(item.id) !== json) {
          ops.push({ ref: col.doc(item.id), data: payload });
        }
      }
    });

    previous.forEach((_json, id) => {
      if (!next.has(id)) ops.push({ ref: col.doc(id), data: null });
    });

    for (let i = 0; i < ops.length; i += 400) {
      const batch = fb.firestore.batch();
      ops.slice(i, i + 400).forEach(op => {
        if (op.data === null) batch.delete(op.ref);
        else batch.set(op.ref, op.data);
      });
      await batch.commit();
    }

    this.remoteSnapshots[name] = next;
    this.writeLocalCache(name);
  },

  pushPreferences: async function () {
    const fb = window.CaprimaxFirebase;
    if (!fb || !fb.firestore || !fb.currentUser) return;
    await fb.firestore
      .collection('users').doc(fb.currentUser.uid)
      .collection('settings').doc('preferences')
      .set({ milkPrice: this.getMilkPrice() }, { merge: true });
  },

  /** Remove the Firestore document id before writing the record */
  stripId: function (item) {
    const clone = Object.assign({}, item);
    delete clone.id;
    return JSON.parse(JSON.stringify(clone));
  },

  saveAnimals: function () { this.saveCollection('animals'); },
  saveRepro: function () { this.saveCollection('repro'); },
  saveEmbryo: function () { this.saveCollection('embryo'); },
  saveMilk: function () { this.saveCollection('milk'); },
  saveHealth: function () { this.saveCollection('health'); },
  saveInventory: function () { this.saveCollection('inventory'); },
  saveFinance: function () { this.saveCollection('finance'); },

  /**
   * Setup Navigation Listeners
   */
  initNavigation: function () {
    const sidebarLinks = document.querySelectorAll('.sidebar-link');
    const mobileNavItems = document.querySelectorAll('.mobile-nav-item');
    const mobileToggle = document.getElementById('mobileSidebarToggle');
    const sidebar = document.getElementById('appSidebar');

    const switchView = (viewName) => {
      this.activeView = viewName;

      sidebarLinks.forEach(link => {
        if (link.dataset.view === viewName) link.classList.add('active');
        else link.classList.remove('active');
      });

      mobileNavItems.forEach(item => {
        if (item.dataset.view === viewName) item.classList.add('active');
        else item.classList.remove('active');
      });

      const titleEl = document.getElementById('pageViewTitle');
      if (titleEl) {
        const titles = {
          dashboard: 'Resumen del Hato Caprino & AIoT',
          animals: 'Fichas Individuales de Animales',
          reproduction: 'Control Reproductivo e Inseminación Artificial',
          embryo: 'Donación y Trasplante de Embriones',
          milk: 'Seguimiento de Producción de Leche',
          health: 'Gestión Sanitaria y Tratamientos',
          inventory: 'Campos, Hatos, Lotes e Inventario',
          finance: 'Análisis de Rentabilidad y Costos'
        };
        titleEl.textContent = titles[viewName] || 'Plataforma Caprina';
      }

      if (sidebar) sidebar.classList.remove('mobile-open');

      document.querySelectorAll('.platform-view').forEach(v => v.classList.remove('active'));
      const targetView = document.getElementById(`view-${viewName}`);
      if (targetView) targetView.classList.add('active');

      this.renderActiveView();
    };

    sidebarLinks.forEach(link => {
      link.addEventListener('click', () => switchView(link.dataset.view));
    });

    mobileNavItems.forEach(item => {
      item.addEventListener('click', () => switchView(item.dataset.view));
    });

    if (mobileToggle && sidebar) {
      mobileToggle.addEventListener('click', () => {
        sidebar.classList.toggle('mobile-open');
      });
    }

    const quickAddBtn = document.getElementById('quickAddAnimalBtn');
    if (quickAddBtn) {
      quickAddBtn.onclick = () => openAddAnimalModal();
    }

    const searchInput = document.getElementById('animalSearchInput');
    const breedFilter = document.getElementById('animalBreedFilter');
    const statusFilter = document.getElementById('animalStatusFilter');

    if (searchInput) searchInput.addEventListener('input', () => this.renderAnimalsTable());
    if (breedFilter) breedFilter.addEventListener('change', () => this.renderAnimalsTable());
    if (statusFilter) statusFilter.addEventListener('change', () => this.renderAnimalsTable());
  },

  /**
   * Connect to Realtime Telemetry from Realtime DB
   */
  /**
   * Telemetry panel. No collar hardware is connected yet, so the panel shows
   * placeholders: the previous version pushed invented readings (38.6 °C and
   * 5.8 L per animal) to Realtime Database, which the RTDB rules rejected.
   */
  initRealtimeTelemetry: function () {
    const tempEl = document.getElementById('rtdbTemp');
    const waterEl = document.getElementById('rtdbWater');
    const sensorsEl = document.getElementById('rtdbSensors');

    if (tempEl) tempEl.textContent = '-- °C';
    if (waterEl) waterEl.textContent = '0 L/día';
    if (sensorsEl) sensorsEl.textContent = '0 Activos';
  },

  /**
   * Render active view content
   */
  renderActiveView: function () {
    switch (this.activeView) {
      case 'dashboard':
        this.renderDashboard();
        break;
      case 'animals':
        this.renderAnimalsTable();
        break;
      case 'reproduction':
        this.renderReproTable();
        break;
      case 'embryo':
        this.renderEmbryoCards();
        break;
      case 'milk':
        this.renderMilkTable();
        this.renderMilkKPIs();
        break;
      case 'health':
        this.renderHealthTable();
        break;
      case 'inventory':
        this.renderInventoryTable();
        break;
      case 'finance':
        this.renderFinanceTable();
        this.renderFinanceKPIs();
        break;
    }
  },

  /**
   * VIEW 1: Dashboard KPI & Real Alerts
   */
  renderDashboard: function () {
    const totalAnimalsEl = document.getElementById('kpiTotalAnimals');
    const dailyMilkEl = document.getElementById('kpiDailyMilk');
    const pendingBirthsEl = document.getElementById('kpiPendingBirths');
    const reproEffEl = document.getElementById('kpiReproEfficiency');

    if (totalAnimalsEl) {
      totalAnimalsEl.textContent = plural(this.animals.length, 'cabeza', 'cabezas');
    }

    const todayStr = todayISO();
    const todayMilk = this.milkLogs
      .filter(m => m.date === todayStr)
      .reduce((acc, curr) => acc + (curr.total || 0), 0);
    
    if (dailyMilkEl) {
      dailyMilkEl.textContent = `${todayMilk.toFixed(1)} L`;
    }

    // Dynamic pending births (next 30 days)
    const todayMs = Date.now();
    const upcomingBirths = this.reproLogs.filter(r => {
      if (!r.expectedKiddingDate) return false;
      const diffDays = Math.ceil((new Date(r.expectedKiddingDate).getTime() - todayMs) / (1000 * 60 * 60 * 24));
      return diffDays >= 0 && diffDays <= 30;
    });

    if (pendingBirthsEl) {
      pendingBirthsEl.textContent = `${upcomingBirths.length} en 30 días`;
    }

    if (reproEffEl) {
      if (this.reproLogs.length === 0) {
        reproEffEl.textContent = `-`;
      } else {
        const positiveCount = this.reproLogs.filter(r => (r.diag || '').toLowerCase().includes('positivo') || (r.diag || '').toLowerCase().includes('gestación')).length;
        const effPct = Math.round((positiveCount / this.reproLogs.length) * 100);
        reproEffEl.textContent = `${effPct}%`;
      }
    }

    // Dynamic Alerts
    const alertsTableBody = document.getElementById('alertsTableBody');
    const alertCountBadge = document.getElementById('alertCountBadge');
    if (!alertsTableBody) return;

    alertsTableBody.innerHTML = '';

    const alertList = [];

    upcomingBirths.forEach(ub => {
      alertList.push({
        event: 'Parto próximo esperado',
        animal: `${ub.tag}`,
        detail: `Inseminación: ${ub.serviceDate || 'Reciente'}. Parto estimado: ${ub.expectedKiddingDate}`,
        date: ub.expectedKiddingDate,
        action: '<span class="status-pill celo">Preparar Paridera</span>'
      });
    });

    this.healthLogs.forEach(h => {
      if (h.withdrawal && h.withdrawal > 0) {
        alertList.push({
          event: 'Retiro de leche activo',
          animal: `${h.tag}`,
          detail: `Tratamiento: ${h.product || h.type}. Días retiro: ${h.withdrawal}`,
          date: h.date,
          action: '<span class="status-pill gestante">No Ordeñar</span>'
        });
      }
    });

    if (alertCountBadge) {
      alertCountBadge.textContent = `${alertList.length} Activas`;
    }

    if (alertList.length === 0) {
      alertsTableBody.innerHTML = `
        <tr>
          <td colspan="4" style="text-align:center; padding: 24px; color: var(--color-charcoal-light);">
            <span style="display:inline-flex; align-items:center; justify-content:center; gap:8px;">
              <svg aria-hidden="true" fill="none" height="16" stroke="#2E7D32" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24" width="16"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              No hay alertas pendientes. Su hato está actualizado.
            </span>
          </td>
        </tr>
      `;
    } else {
      alertList.forEach(item => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td><strong>${item.event}</strong><br><span style="font-size:0.8rem; color:var(--color-gold-dark);">${item.animal}</span></td>
          <td>${item.detail}</td>
          <td><strong>${item.date}</strong></td>
          <td>${item.action}</td>
        `;
        alertsTableBody.appendChild(tr);
      });
    }
  },

  /**
   * VIEW 2: Animals Master Table & Filtering
   */
  renderAnimalsTable: function () {
    const tbody = document.getElementById('animalTableBody');
    if (!tbody) return;

    const query = (document.getElementById('animalSearchInput')?.value || '').toLowerCase();
    const breed = document.getElementById('animalBreedFilter')?.value || '';
    const status = document.getElementById('animalStatusFilter')?.value || '';

    const filtered = this.animals.filter(a => {
      const matchQuery = a.tag.toLowerCase().includes(query) || a.name.toLowerCase().includes(query) || (a.lote || '').toLowerCase().includes(query);
      const matchBreed = breed === '' || a.breed === breed;
      const matchStatus = status === '' || a.status === status;
      return matchQuery && matchBreed && matchStatus;
    });

    tbody.innerHTML = '';

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center; padding:40px; color:var(--color-charcoal-light);">
            <div style="margin-bottom:10px; color:var(--color-gold-primary);">${capriIcon('inbox', 30)}</div>
            <strong>No hay animales registrados aún en su hato.</strong><br>
            <span style="font-size:0.88rem;">Haga clic arriba en <strong>"+ Registrar Cabra / Reproductor"</strong> para ingresar sus primeros animales.</span>
          </td>
        </tr>
      `;
      return;
    }

    filtered.forEach(a => {
      const statusClass = a.status.toLowerCase().replace(/[^a-z]/g, '');
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${a.tag}</strong></td>
        <td><strong>${a.name}</strong><br><span style="font-size:0.78rem; color:var(--color-charcoal-light);">${a.lote || 'Sin Lote'}</span></td>
        <td><span class="status-pill" style="background:rgba(201, 158, 102, 0.12); color:var(--color-gold-dark);">${a.breed}</span></td>
        <td>${a.gender}<br><span style="font-size:0.78rem;">Nac: ${a.birthDate}</span></td>
        <td><strong>${a.weight} kg</strong><br><span style="font-size:0.78rem; color:#2E7D32;">BCS: ${a.bcs}</span></td>
        <td><span class="status-pill ${statusClass}">${a.status}</span></td>
        <td>
          <span style="font-size:0.78rem;">Madre: ${a.dam || 'Sin registro'}</span><br>
          <span style="font-size:0.78rem; color:var(--color-gold-dark);">Vientre: ${a.surrogate || 'Propia'}</span>
        </td>
        <td>
          <button class="btn btn-secondary" style="padding:4px 10px; font-size:0.78rem;" onclick="CaprimaxPlatform.viewAnimalDetails('${a.tag}')">
            ${capriIcon('search', 13)} Ver Ficha
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  },

  viewAnimalDetails: function (tag) {
    const animal = this.animals.find(a => a.tag === tag);
    if (!animal) return;

    this.showToast(`Ficha ${animal.tag} - ${animal.name}: Raza ${animal.breed}, ${animal.weight}kg, Estado: ${animal.status}.`, 'success');
  },

  /**
   * VIEW 3: Reproduction Table
   */
  renderReproTable: function () {
    const tbody = document.getElementById('reproTableBody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (this.reproLogs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center; padding:35px; color:var(--color-charcoal-light);">
            <div style="margin-bottom:8px; color:var(--color-gold-primary);">${capriIcon('calendar', 26)}</div>
            <strong>No hay registros de inseminación artificial o celos.</strong><br>
            <span style="font-size:0.88rem;">Haga clic en <strong>"+ Registrar Celo / Inseminación"</strong> para añadir su primer servicio.</span>
          </td>
        </tr>
      `;
      return;
    }

    this.reproLogs.forEach(r => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${r.tag}</strong></td>
        <td><span class="status-pill celo">${r.heatType}</span></td>
        <td><strong>${r.technique}</strong></td>
        <td>${r.semenType}</td>
        <td><strong>${r.sireCode}</strong></td>
        <td><span class="status-pill receptora">${r.diag}</span></td>
        <td><strong style="color:var(--color-gold-dark);">${r.expectedKiddingDate}</strong> (150d)</td>
        <td>
          <button class="btn btn-secondary" style="padding:4px 8px; font-size:0.78rem;" onclick="CaprimaxPlatform.showToast('Revisión ecográfica registrada', 'success')">
            ${capriIcon('monitor', 13)} Ecografía
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  },

  /**
   * VIEW 4: Embryo Cards
   */
  renderEmbryoCards: function () {
    const container = document.getElementById('embryoLineageContainer');
    if (!container) return;

    container.innerHTML = '';

    if (this.embryoLogs.length === 0) {
      container.innerHTML = `
        <div style="text-align:center; padding:40px; color:var(--color-charcoal-light);">
          <div style="margin-bottom:8px; color:var(--color-gold-primary);">${capriIcon('branch', 26)}</div>
            <strong>No hay transferencias embrionarias registradas.</strong><br>
          <span style="font-size:0.88rem;">Haga clic en <strong>"+ Registrar Transferencia de Embrión"</strong> para vincular madres donantes y receptoras.</span>
        </div>
      `;
      return;
    }

    this.embryoLogs.forEach(e => {
      const div = document.createElement('div');
      div.className = 'lineage-card';
      div.innerHTML = `
        <div class="lineage-header">
          <span class="status-pill donante">Embrión ${e.id} (${e.type})</span>
          <span style="font-size:0.82rem; color:var(--color-charcoal-light);">Fecha: ${e.date}</span>
        </div>
        <div class="lineage-grid">
          <div class="lineage-box">
            <div style="font-size:0.75rem; color:var(--color-gold-dark); font-weight:700;">MADRE DONANTE GENÉTICA</div>
            <div style="font-size:1.1rem; font-weight:800; margin-top:4px;">${e.donorTag}</div>
            <div style="font-size:0.75rem; color:var(--color-charcoal-light);">Padre: ${e.sireTag}</div>
          </div>
          <div class="lineage-arrow">${capriIcon('arrowRight', 14)} Transferencia ${capriIcon('arrowRight', 14)}</div>
          <div class="lineage-box">
            <div style="font-size:0.75rem; color:#2E7D32; font-weight:700;">MADRE RECEPTORA VIENTRE</div>
            <div style="font-size:1.1rem; font-weight:800; margin-top:4px;">${e.recipientTag}</div>
            <div style="font-size:0.75rem; color:var(--color-charcoal-light);">${e.status}</div>
          </div>
        </div>
      `;
      container.appendChild(div);
    });
  },

  /**
   * VIEW 5: Milk Table
   */
  renderMilkTable: function () {
    const tbody = document.getElementById('milkTableBody');
    const milkTotalTodayEl = document.getElementById('milkTotalToday');
    if (!tbody) return;

    const todayStr = todayISO();
    const todayMilk = this.milkLogs
      .filter(m => m.date === todayStr)
      .reduce((acc, curr) => acc + (curr.total || 0), 0);

    if (milkTotalTodayEl) {
      milkTotalTodayEl.textContent = `${todayMilk.toFixed(1)} L`;
    }

    tbody.innerHTML = '';

    if (this.milkLogs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="text-align:center; padding:35px; color:var(--color-charcoal-light);">
            <div style="margin-bottom:8px; color:var(--color-gold-primary);">${capriIcon('droplet', 26)}</div>
            <strong>No hay controles de ordeño ni pesajes de leche registrados.</strong><br>
            <span style="font-size:0.88rem;">Haga clic arriba en <strong>"+ Pesaje de Leche Diario"</strong> para ingresar sus mediciones.</span>
          </td>
        </tr>
      `;
      return;
    }

    this.milkLogs.forEach(m => {
      const pct = Math.min(100, Math.round((m.total / 5.0) * 100));
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${m.date}</td>
        <td><strong>${m.tag}</strong></td>
        <td>${m.lote || 'Lote General'}</td>
        <td>${m.am} L</td>
        <td>${m.pm} L</td>
        <td><strong style="color:var(--color-gold-dark); font-size:1.05rem;">${m.total} L</strong></td>
        <td style="width:180px;">
          <div style="font-size:0.75rem; display:flex; justify-content:space-between;">
            <span>Rendimiento</span>
            <span>${pct}%</span>
          </div>
          <div class="lactation-bar-outer">
            <div class="lactation-bar-inner" style="width: ${pct}%;"></div>
          </div>
        </td>
      `;
      tbody.appendChild(tr);
    });
  },

  /**
   * VIEW 6: Health Table
   */
  renderHealthTable: function () {
    const tbody = document.getElementById('healthTableBody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (this.healthLogs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" style="text-align:center; padding:35px; color:var(--color-charcoal-light);">
            <div style="margin-bottom:8px; color:var(--color-gold-primary);">${capriIcon('shield', 26)}</div>
            <strong>No hay eventos sanitarios o tratamientos registrados.</strong><br>
            <span style="font-size:0.88rem;">Haga clic arriba en <strong>"+ Registrar Evento Sanitario"</strong> para registrar vacunas o desparasitaciones.</span>
          </td>
        </tr>
      `;
      return;
    }

    this.healthLogs.forEach(h => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${h.date}</td>
        <td><strong>${h.tag}</strong></td>
        <td><span class="status-pill gestante">${h.type}</span></td>
        <td><strong>${h.product}</strong></td>
        <td>${h.dose}</td>
        <td><span class="status-pill celo">${h.withdrawal} Días Retiro</span></td>
        <td>${h.vet}</td>
      `;
      tbody.appendChild(tr);
    });
  },

  /**
   * VIEW 7: Inventory Table
   */
  renderInventoryTable: function () {
    const tbody = document.getElementById('inventoryTableBody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (this.inventoryLogs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align:center; padding:35px; color:var(--color-charcoal-light);">
            <div style="margin-bottom:8px; color:var(--color-gold-primary);">${capriIcon('package', 26)}</div>
            <strong>No hay movimientos de inventario registrados.</strong><br>
            <span style="font-size:0.88rem;">Haga clic arriba en <strong>"+ Movimiento de Inventario"</strong> para registrar compras o nacimientos.</span>
          </td>
        </tr>
      `;
      return;
    }

    this.inventoryLogs.forEach(inv => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${inv.date}</td>
        <td><span class="status-pill donante">${inv.type}</span></td>
        <td><strong>${inv.tag}</strong></td>
        <td>${inv.origin}</td>
        <td>${inv.detail} (${pen(inv.value)})</td>
        <td>Administrador Hato</td>
      `;
      tbody.appendChild(tr);
    });
  },

  /**
   * VIEW 7: Milk KPIs — computed from the real weighings and animal states
   */
  renderMilkKPIs: function () {
    const avgEl = document.getElementById('milkAvgPerGoat');
    const lactatingEl = document.getElementById('milkLactatingCount');
    const dryEl = document.getElementById('milkDrySoon');
    if (!avgEl && !lactatingEl && !dryEl) return;

    const lactating = this.animals.filter(a => a.status === 'Lactando');

    // Average daily litres per lactating goat over the last 7 days with records
    const since = Date.now() - 6 * DAY_MS;
    const recent = this.milkLogs.filter(m => {
      const t = Date.parse(m.date);
      return !isNaN(t) && t >= since;
    });
    const daysWithRecords = new Set(recent.map(m => m.date));
    const litres = recent.reduce((acc, m) => acc + (Number(m.total) || 0), 0);
    const avg = (daysWithRecords.size > 0 && lactating.length > 0)
      ? litres / daysWithRecords.size / lactating.length
      : 0;

    if (avgEl) avgEl.textContent = `${avg.toFixed(1)} L/día`;
    if (lactatingEl) lactatingEl.textContent = plural(lactating.length, 'Cabra', 'Cabras');

    // Drying forecast: service + gestation + lactation falling in the next 30 days
    if (dryEl) {
      const lactatingTags = new Set(lactating.map(a => (a.tag || '').toUpperCase()).filter(Boolean));
      const dueTags = new Set();
      this.reproLogs.forEach(r => {
        const tag = (r.tag || '').toUpperCase();
        if (!lactatingTags.has(tag)) return;
        const service = Date.parse(r.serviceDate);
        if (isNaN(service)) return;
        const dryDate = service + (GESTATION_DAYS + LACTATION_DAYS) * DAY_MS;
        const daysLeft = Math.ceil((dryDate - Date.now()) / DAY_MS);
        if (daysLeft >= 0 && daysLeft <= 30) dueTags.add(tag);
      });
      dryEl.textContent = plural(dueTags.size, 'Cabra', 'Cabras');
    }
  },

  /**
   * Price per litre stored for the current user (falls back to the default).
   */
  getMilkPrice: function () {
    if (typeof this.milkPrice === 'number' && isFinite(this.milkPrice)) return this.milkPrice;
    const raw = parseFloat(localStorage.getItem(this.getUserKey('caprimax_milk_price')));
    return (isFinite(raw) && raw >= 0) ? raw : DEFAULT_MILK_PRICE;
  },

  setMilkPrice: function (value) {
    const price = parseFloat(value);
    if (!isFinite(price) || price < 0) return;
    this.milkPrice = price;
    localStorage.setItem(this.getUserKey('caprimax_milk_price'), String(price));

    if (this.cloudReady) {
      clearTimeout(this.priceTimer);
      this.priceTimer = setTimeout(() => {
        this.pushPreferences().catch(err => console.warn('[Firestore] Precio no sincronizado:', err));
      }, 400);
    }
  },

  /**
   * Bind the inline price editor. Saves on every keystroke and repaints the
   * three KPIs that depend on it, without stealing focus from the field.
   */
  initMilkPriceInput: function () {
    const input = document.getElementById('milkPriceInput');
    if (!input) return;

    this.refreshMilkPriceInput();

    if (input.dataset.bound === '1') return;
    input.dataset.bound = '1';

    input.addEventListener('input', () => {
      const value = parseFloat(input.value);
      if (!isFinite(value) || value < 0) return;
      this.setMilkPrice(value);
      this.renderFinanceKPIs();
    });

    input.addEventListener('blur', () => {
      input.value = this.getMilkPrice().toFixed(2);
    });
  },

  /** Show the current price without stealing focus from the field */
  refreshMilkPriceInput: function () {
    const input = document.getElementById('milkPriceInput');
    if (!input || document.activeElement === input) return;
    input.value = this.getMilkPrice().toFixed(2);
  },

  /**
   * VIEW 8: Financial KPIs — computed from registered costs and milk weighings
   */
  renderFinanceKPIs: function () {
    const costEl = document.getElementById('costPerHead');
    const incomeEl = document.getElementById('incomePerHead');
    const marginEl = document.getElementById('netMargin');
    const roiEl = document.getElementById('annualRoi');
    if (!costEl && !incomeEl && !marginEl && !roiEl) return;

    const month = currentMonth();
    const heads = this.animals.length;

    const costMonth = this.financeLogs
      .filter(f => monthOf(f.date) === month)
      .reduce((acc, f) => acc + (Number(f.amount) || 0), 0);

    const litresMonth = this.milkLogs
      .filter(m => monthOf(m.date) === month)
      .reduce((acc, m) => acc + (Number(m.total) || 0), 0);

    const milkPrice = this.getMilkPrice();
    const incomeMonth = litresMonth * milkPrice;
    const costPerHead = heads > 0 ? costMonth / heads : 0;
    const incomePerHead = heads > 0 ? incomeMonth / heads : 0;
    const marginPerHead = incomePerHead - costPerHead;

    if (costEl) costEl.textContent = pen(costPerHead);
    if (incomeEl) {
      incomeEl.textContent = pen(incomePerHead);
      incomeEl.title = `Litros del mes × S/ ${milkPrice.toFixed(2)}/L ÷ número de animales del hato`;

      const priceInput = document.getElementById('milkPriceInput');
      if (priceInput && document.activeElement !== priceInput) {
        priceInput.value = milkPrice.toFixed(2);
      }
    }
    if (marginEl) {
      marginEl.textContent = (marginPerHead > 0 ? '+' : '') + pen(marginPerHead);
      marginEl.style.color = marginPerHead < 0 ? '#C62828' : '#2E7D32';
    }
    if (roiEl) {
      if (costPerHead > 0) {
        const roi = (marginPerHead / costPerHead) * 100;
        roiEl.textContent = `${roi.toFixed(1)}%`;
        roiEl.style.color = roi < 0 ? '#C62828' : 'var(--color-gold-dark)';
      } else {
        roiEl.textContent = '—';
        roiEl.style.color = 'var(--color-gold-dark)';
      }
    }
  },

  /**
   * VIEW 8: Financial Table
   */
  renderFinanceTable: function () {
    const tbody = document.getElementById('financeTableBody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (this.financeLogs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align:center; padding:35px; color:var(--color-charcoal-light);">
            <div style="margin-bottom:8px; color:var(--color-gold-primary);">${capriIcon('dollar', 26)}</div>
            <strong>No hay costos operativos registrados aún.</strong><br>
            <span style="font-size:0.88rem;">Haga clic arriba en <strong>"+ Registrar Costo Operativo"</strong> para llevar el balance de la finca.</span>
          </td>
        </tr>
      `;
      return;
    }

    this.financeLogs.forEach(f => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><span class="status-pill sire">${f.category}</span></td>
        <td><strong>${f.concept}</strong></td>
        <td><strong style="color:var(--color-charcoal-dark);">${pen(f.amount)}</strong></td>
        <td><strong style="color:var(--color-gold-dark);">${pen(f.perHead)} /cabeza</strong></td>
        <td>${f.date}</td>
      `;
      tbody.appendChild(tr);
    });
  },

  /**
   * Submit Handlers for Modals
   */
  initFormHandlers: function () {
    // Add Animal Form
    const addAnimalForm = document.getElementById('addAnimalForm');
    if (addAnimalForm) {
      addAnimalForm.onsubmit = (e) => {
        e.preventDefault();
        const newAnimal = {
          tag: document.getElementById('mTag').value.trim().toUpperCase(),
          name: document.getElementById('mName').value.trim(),
          breed: document.getElementById('mBreed').value,
          gender: document.getElementById('mGender').value,
          birthDate: document.getElementById('mBirthDate').value,
          weight: parseFloat(document.getElementById('mWeight').value || 50),
          bcs: document.getElementById('mBcs').value,
          status: document.getElementById('mStatus').value,
          lote: document.getElementById('mLote').value.trim() || 'Lote General',
          dam: document.getElementById('mDam').value.trim() || 'Sin registro',
          surrogate: document.getElementById('mSurrogate').value.trim() || 'Propia'
        };

        this.animals.unshift(newAnimal);
        this.saveAnimals();
        closeModal('addAnimalModal');
        addAnimalForm.reset();
        this.renderActiveView();
        this.showToast(`Animal ${newAnimal.tag} (${newAnimal.name}) guardado con éxito.`, 'success');
      };
    }

    // Repro Form
    const reproForm = document.getElementById('reproForm');
    if (reproForm) {
      reproForm.onsubmit = (e) => {
        e.preventDefault();
        const serviceDate = document.getElementById('rServiceDate').value;
        const d = new Date(serviceDate);
        d.setDate(d.getDate() + 150);
        const expectedKiddingDate = d.toISOString().split('T')[0];

        const newRepro = {
          tag: document.getElementById('rTag').value.trim().toUpperCase(),
          heatType: document.getElementById('rHeatType').value,
          technique: document.getElementById('rTechnique').value,
          semenType: document.getElementById('rSemenType').value,
          sireCode: document.getElementById('rSireCode').value.trim(),
          diag: 'Confirmado Positivo (Gestante)',
          serviceDate: serviceDate,
          expectedKiddingDate: expectedKiddingDate
        };

        this.reproLogs.unshift(newRepro);
        this.saveRepro();
        closeModal('reproModal');
        reproForm.reset();
        this.renderActiveView();
        this.showToast(`Servicio IA para ${newRepro.tag} registrado. Parto esperado: ${expectedKiddingDate}`, 'success');
      };
    }

    // Embryo Form
    const embryoForm = document.getElementById('embryoForm');
    if (embryoForm) {
      embryoForm.onsubmit = (e) => {
        e.preventDefault();
        const newEmbryo = {
          id: 'EMB-' + Math.floor(1000 + Math.random() * 9000),
          type: document.getElementById('eType').value,
          donorTag: document.getElementById('eDonorTag').value.trim(),
          recipientTag: document.getElementById('eRecipientTag').value.trim(),
          sireTag: document.getElementById('eSireTag').value.trim(),
          date: document.getElementById('eDate').value,
          status: 'Transferencia Exitosa (Vientre Receptora)'
        };

        this.embryoLogs.unshift(newEmbryo);
        this.saveEmbryo();
        closeModal('embryoModal');
        embryoForm.reset();
        this.renderActiveView();
        this.showToast(`Transferencia de embrión ${newEmbryo.id} guardada.`, 'success');
      };
    }

    // Milk Form
    const milkForm = document.getElementById('milkForm');
    if (milkForm) {
      milkForm.onsubmit = (e) => {
        e.preventDefault();
        const am = parseFloat(document.getElementById('mkAm').value || 0);
        const pm = parseFloat(document.getElementById('mkPm').value || 0);
        const newMilk = {
          date: todayISO(),
          tag: document.getElementById('mkTag').value.trim().toUpperCase(),
          lote: 'Lote General',
          am: am,
          pm: pm,
          total: parseFloat((am + pm).toFixed(1))
        };

        this.milkLogs.unshift(newMilk);
        this.saveMilk();
        closeModal('milkModal');
        milkForm.reset();
        this.renderActiveView();
        this.showToast(`Pesaje de leche (${newMilk.total} L) guardado para ${newMilk.tag}.`, 'success');
      };
    }

    // Health Form
    const healthForm = document.getElementById('healthForm');
    if (healthForm) {
      healthForm.onsubmit = (e) => {
        e.preventDefault();
        const newHealth = {
          date: todayISO(),
          tag: document.getElementById('hTag').value.trim().toUpperCase(),
          type: document.getElementById('hType').value,
          product: document.getElementById('hProduct').value.trim(),
          dose: document.getElementById('hDose').value.trim(),
          withdrawal: parseInt(document.getElementById('hWithdrawal').value || 0, 10),
          vet: document.getElementById('hVet').value.trim() || 'Dr. Veterinario'
        };

        this.healthLogs.unshift(newHealth);
        this.saveHealth();
        closeModal('healthModal');
        healthForm.reset();
        this.renderActiveView();
        this.showToast(`Evento sanitario registrado para ${newHealth.tag}. Retiro: ${newHealth.withdrawal} días.`, 'success');
      };
    }
  },

  showToast: function (msg, type = 'success') {
    const toast = document.getElementById('toastNotification');
    const toastMessage = document.getElementById('toastMessage');
    if (!toast || !toastMessage) return;

    toastMessage.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => {
      toast.classList.remove('show');
    }, 4500);
  }
};

// Global Modal Functions
function openAddAnimalModal() {
  const m = document.getElementById('addAnimalModal');
  if (m) m.classList.add('open');
}

function openReproModal() {
  const m = document.getElementById('reproModal');
  if (m) m.classList.add('open');
}

function openEmbryoModal() {
  const m = document.getElementById('embryoModal');
  if (m) m.classList.add('open');
}

function openMilkModal() {
  const m = document.getElementById('milkModal');
  if (m) m.classList.add('open');
}

function openHealthModal() {
  const m = document.getElementById('healthModal');
  if (m) m.classList.add('open');
}

function openInventoryModal() {
  const type = prompt("Tipo de movimiento de inventario (Ej. Entrada por Compra / Nacimiento / Baja):", "Entrada por Compra");
  if (!type) return;
  const tag = prompt("Arete o identificador:", "CAP-NEW");
  if (!tag) return;
  const detail = prompt("Detalle del movimiento:", "Animal ingresado al hato");
  const value = parseFloat(prompt("Valor estimado (S/):", "560") || "0");

  const newInv = {
    date: todayISO(),
    type: type,
    tag: tag.toUpperCase(),
    origin: 'Registro Usuario',
    detail: detail,
    value: value
  };

  CaprimaxPlatform.inventoryLogs.unshift(newInv);
  CaprimaxPlatform.saveInventory();
  CaprimaxPlatform.renderActiveView();
  CaprimaxPlatform.showToast(`Movimiento de inventario guardado para ${tag}.`, 'success');
}

function openCostModal() {
  const category = prompt("Categoría del costo (Ej. Alimentación / Sanidad / Genética):", "Alimentación / Concentrado");
  if (!category) return;
  const concept = prompt("Concepto / Proveedor:", "Saco Alimento Lactancia");
  if (!concept) return;
  const amount = parseFloat(prompt("Monto total (S/):", "940") || "0");

  const heads = CaprimaxPlatform.animals.length || 1;
  const perHead = parseFloat((amount / heads).toFixed(2));

  const newCost = {
    category: category,
    concept: concept,
    amount: amount,
    perHead: perHead,
    date: todayISO()
  };

  CaprimaxPlatform.financeLogs.unshift(newCost);
  CaprimaxPlatform.saveFinance();
  CaprimaxPlatform.renderActiveView();
  CaprimaxPlatform.showToast(`Costo de ${pen(amount)} registrado.`, 'success');
}

function closeModal(modalId) {
  const m = document.getElementById(modalId);
  if (m) m.classList.remove('open');
}

function exportAnimalsCSV() {
  const data = CaprimaxPlatform.animals;
  if (!data || data.length === 0) {
    CaprimaxPlatform.showToast('No hay animales para exportar.', 'warning');
    return;
  }

  let csvContent = "data:text/csv;charset=utf-8,Arete,Nombre,Raza,Sexo,Nacimiento,Peso,BCS,Estado,Lote,MadreGenetica,MadreReceptora\n";
  data.forEach(a => {
    csvContent += `"${a.tag}","${a.name}","${a.breed}","${a.gender}","${a.birthDate}","${a.weight}","${a.bcs}","${a.status}","${a.lote}","${a.dam}","${a.surrogate}"\n`;
  });

  const encodedUri = encodeURI(csvContent);
  const link = document.createElement("a");
  link.setAttribute("href", encodedUri);
  link.setAttribute("download", `Hato_Caprino_CAPRIMAX_${todayISO()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  CaprimaxPlatform.showToast('Reporte CSV del Hato exportado exitosamente.', 'success');
}

window.CaprimaxPlatform = CaprimaxPlatform;
