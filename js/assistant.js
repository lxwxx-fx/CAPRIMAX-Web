/**
 * CAPRIMAX — Asistente de IA del panel
 * ------------------------------------------------------------------
 * Chat flotante que responde usando los datos reales del hato (Firestore)
 * y el Worker de IA de CAPRIMAX. El visitante nunca debe pegar claves.
 */

const CaprimaxAssistant = {
  history: [],
  busy: false,
  built: false,

  WORKER_ENDPOINT: 'https://caprimax-ia.cuymax.workers.dev/chat',
  STATUS: 'Conectado a MAXI · IA',
  MAX_TURNS: 3,

  // ---------------------------------------------------------------- setup
  init: function () {
    if (this.built || !window.CaprimaxPlatform) return;
    this.built = true;
    this.buildUi();
    this.bindUi();
    this.greet();
  },

  // ------------------------------------------------------------------- ui
  buildUi: function () {
    const fab = document.createElement('button');
    fab.className = 'ai-fab';
    fab.id = 'aiFab';
    fab.type = 'button';
    fab.setAttribute('aria-label', 'Abrir asistente de IA');
    fab.innerHTML = this.iconSparkles(24);
    document.body.appendChild(fab);

    const panel = document.createElement('section');
    panel.className = 'ai-panel';
    panel.id = 'aiPanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Asistente CAPRIMAX');
    panel.innerHTML = `
      <header class="ai-head">
        <span class="ai-avatar">${this.iconSparkles(18)}</span>
        <div class="ai-head-text">
          <strong>Asistente CAPRIMAX</strong>
          <span id="aiStatus">${this.STATUS}</span>
        </div>
        <button class="ai-close" id="aiClose" type="button" aria-label="Cerrar asistente">✕</button>
      </header>

      <div class="ai-body" id="aiMessages" aria-live="polite"></div>

      <div class="ai-suggest" id="aiSuggestions"></div>

      <form class="ai-input-row" id="aiForm">
        <textarea id="aiInput" rows="1" placeholder="Pregunta sobre tu hato…" aria-label="Escribe tu pregunta"></textarea>
        <button type="submit" id="aiSend" aria-label="Enviar pregunta">${this.iconArrow()}</button>
      </form>

      <div class="ai-foot">
        <span>Respuestas generadas con IA: verifica las decisiones sanitarias.</span>
        <span>Impulsado por MAXI · CAPRIMAX</span>
      </div>
    `;
    document.body.appendChild(panel);

    this.panel = panel;
    this.fab = fab;
    this.messagesEl = panel.querySelector('#aiMessages');
    this.inputEl = panel.querySelector('#aiInput');
    this.sendBtn = panel.querySelector('#aiSend');
    this.statusEl = panel.querySelector('#aiStatus');
    this.suggestEl = panel.querySelector('#aiSuggestions');
  },

  bindUi: function () {
    this.fab.addEventListener('click', () => this.toggle());
    this.panel.querySelector('#aiClose').addEventListener('click', () => this.close());

    this.panel.querySelector('#aiForm').addEventListener('submit', event => {
      event.preventDefault();
      this.submit();
    });

    this.inputEl.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        this.submit();
      }
    });

    this.inputEl.addEventListener('input', () => {
      this.inputEl.style.height = 'auto';
      this.inputEl.style.height = Math.min(this.inputEl.scrollHeight, 96) + 'px';
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.panel.classList.contains('open')) this.close();
    });
  },

  setStatus: function (text) {
    if (this.statusEl) this.statusEl.textContent = text;
  },

  open: function () {
    this.panel.classList.add('open');
    this.fab.setAttribute('aria-expanded', 'true');
    setTimeout(() => this.inputEl.focus(), 80);
    this.scrollToEnd();
  },

  close: function () {
    this.panel.classList.remove('open');
    this.fab.setAttribute('aria-expanded', 'false');
  },

  toggle: function () {
    if (this.panel.classList.contains('open')) this.close();
    else this.open();
  },

  // -------------------------------------------------------------- messages
  addMessage: function (role, text, extraClass) {
    const el = document.createElement('div');
    el.className = 'ai-msg ' + role + (extraClass ? ' ' + extraClass : '');
    el.textContent = text;
    this.messagesEl.appendChild(el);
    this.scrollToEnd();
    return el;
  },

  showTyping: function () {
    const el = document.createElement('div');
    el.className = 'ai-msg bot ai-typing-wrap';
    el.id = 'aiTyping';
    el.innerHTML = '<span class="ai-typing"><i></i><i></i><i></i></span>';
    this.messagesEl.appendChild(el);
    this.scrollToEnd();
  },

  hideTyping: function () {
    const el = document.getElementById('aiTyping');
    if (el) el.remove();
  },

  scrollToEnd: function () {
    if (this.messagesEl) this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  },

  greet: function () {
    this.addMessage(
      'bot',
      'Hola. Soy MAXI, el asistente de CAPRIMAX y veo los datos de tu hato. ' +
        'Puedo decirte cuánta leche llevas hoy, cómo va tu costo por cabeza o qué partos vienen. ' +
        'También puedes preguntarme con tus propias palabras.'
    );

    this.renderSuggestions();
  },

  renderSuggestions: function () {
    const questions = [
      '¿Cómo va mi hato hoy?',
      '¿Cuánta leche llevo esta semana?',
      '¿Cuál es mi costo por cabeza?',
      '¿Qué partos vienen este mes?'
    ];

    this.suggestEl.innerHTML = '';
    questions.forEach(text => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'ai-chip';
      chip.textContent = text;
      chip.addEventListener('click', () => {
        this.inputEl.value = text;
        this.submit();
      });
      this.suggestEl.appendChild(chip);
    });
  },

  // ------------------------------------------------------------------ chat
  submit: async function () {
    const text = (this.inputEl.value || '').trim();
    if (!text || this.busy) return;

    this.inputEl.value = '';
    this.inputEl.style.height = 'auto';
    this.addMessage('user', text);
    this.busy = true;
    this.sendBtn.disabled = true;
    this.showTyping();
    this.setStatus('Pensando…');

    try {
      const answer = await this.askWorker(text);
      this.hideTyping();
      this.addMessage('bot', answer);
      this.setStatus(this.STATUS);
      this.history.push({ role: 'user', content: text });
      this.history.push({ role: 'assistant', content: answer });
      if (this.history.length > this.MAX_TURNS * 2) {
        this.history = this.history.slice(-this.MAX_TURNS * 2);
      }
    } catch (err) {
      this.hideTyping();
      const basica = this.localAnswer(text);
      this.addMessage('bot', 'No pude conectar con la IA ahora. Con tus datos registrados: ' + basica);
      this.setStatus('IA no disponible · respuesta básica');
      this.history.push({ role: 'user', content: text });
      this.history.push({ role: 'assistant', content: basica });
      if (this.history.length > this.MAX_TURNS * 2) {
        this.history = this.history.slice(-this.MAX_TURNS * 2);
      }
    } finally {
      this.busy = false;
      this.sendBtn.disabled = false;
    }
  },

  // ------------------------------------------------------------- worker api
  askWorker: async function (question) {
    const contexto = this.compactContext(this.buildContext());
    const pregunta = String(question || '').slice(0, 140);
    const contenido = ('Datos actuales del hato: ' + contexto + '\nPregunta: ' + pregunta).slice(0, 600);

    const messages = this.history
      .slice(-(this.MAX_TURNS * 2))
      .map(item => ({ role: item.role, content: String(item.content || '').slice(0, 600) }))
      .concat([{ role: 'user', content: contenido }]);

    let response;
    try {
      response = await fetch(this.WORKER_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: messages })
      });
    } catch (networkError) {
      throw new Error('No hay conexión con el servicio de IA.');
    }

    if (!response.ok) {
      let detail = '';
      try {
        const payload = await response.json();
        detail = (payload.error && payload.error.message) || '';
      } catch (e) {}
      if (response.status === 429) {
        throw new Error('Demasiadas consultas. Espera un momento o escríbenos por WhatsApp.');
      }
      throw new Error('El servicio de IA respondió con un error (' + response.status + '). ' + detail);
    }

    const data = await response.json().catch(() => ({}));
    const reply = String(data.reply || '').trim();
    if (!reply) {
      throw new Error('El modelo no devolvió texto. Intenta reformular la pregunta.');
    }
    return reply;
  },

  compactContext: function (ctx) {
    const h = ctx.hato || {};
    const l = ctx.leche || {};
    const e = ctx.economia || {};
    const r = ctx.reproduccion || {};
    const s = ctx.sanidad || {};
    const i = ctx.inventario || {};
    const estados = Object.keys(h.porEstado || {})
      .map(status => status + ':' + h.porEstado[status])
      .join(', ');

    return [
      'Hato ' + (h.total || 0) + (estados ? ' (' + estados + ')' : ''),
      'Leche hoy ' + (l.hoy_litros || 0) + 'L, 7d ' + (l.ultimos_7_dias_litros || 0) + 'L, mes ' + (l.mes_litros || 0) + 'L a S/' + (l.precio_por_litro || 0),
      'Costos mes S/' + (e.costos_mes || 0) + ', ingreso S/' + (e.ingreso_leche_mes || 0) + ', margen S/' + (e.margen_mes || 0),
      'Servicios ' + (r.servicios_registrados || 0) + ', partos 30d ' + ((r.partos_proximos_30_dias || []).length),
      'Sanidad ' + (s.eventos || 0) + ' eventos, ' + (s.tratamientos_con_retiro_activo || 0) + ' con retiro',
      'Inventario ' + (i.movimientos || 0) + ' movimientos'
    ].join('. ').slice(0, 470);
  },

  // --------------------------------------------------------------- context
  buildContext: function () {
    const P = window.CaprimaxPlatform;
    if (!P) return {};

    const today = this.todayISO();
    const month = today.slice(0, 7);
    const animals = P.animals || [];
    const milk = P.milkLogs || [];
    const finance = P.financeLogs || [];
    const repro = P.reproLogs || [];
    const health = P.healthLogs || [];
    const inventory = P.inventoryLogs || [];

    const byStatus = {};
    animals.forEach(animal => {
      const status = animal.status || 'Sin estado';
      byStatus[status] = (byStatus[status] || 0) + 1;
    });

    const sumBy = (list, field) => list.reduce((total, item) => total + (Number(item[field]) || 0), 0);
    const milkToday = sumBy(milk.filter(m => m.date === today), 'total');
    const milkWeek = sumBy(milk.filter(m => m.date >= this.dateOffset(-6)), 'total');
    const litresMonth = sumBy(milk.filter(m => (m.date || '').slice(0, 7) === month), 'total');
    const costMonth = sumBy(finance.filter(f => (f.date || '').slice(0, 7) === month), 'amount');
    const price = P.getMilkPrice ? P.getMilkPrice() : 0;

    const upcomingBirths = repro
      .filter(r => r.expectedKiddingDate)
      .map(r => ({ tag: r.tag, fecha: r.expectedKiddingDate, dias: Math.ceil((Date.parse(r.expectedKiddingDate) - Date.now()) / 86400000) }))
      .filter(r => r.dias >= 0 && r.dias <= 30);

    const healthOpen = health.filter(h => {
      if (!h.date || !h.withdrawal) return false;
      return Math.ceil((Date.parse(h.date) + h.withdrawal * 86400000 - Date.now()) / 86400000) > 0;
    });

    return {
      fecha: today,
      hato: { total: animals.length, porEstado: byStatus },
      leche: {
        hoy_litros: Number(milkToday.toFixed(1)),
        ultimos_7_dias_litros: Number(milkWeek.toFixed(1)),
        mes_litros: Number(litresMonth.toFixed(1)),
        precio_por_litro: price
      },
      economia: {
        costos_mes: Number(costMonth.toFixed(2)),
        ingreso_leche_mes: Number((litresMonth * price).toFixed(2)),
        margen_mes: Number((litresMonth * price - costMonth).toFixed(2))
      },
      reproduccion: { servicios_registrados: repro.length, partos_proximos_30_dias: upcomingBirths },
      sanidad: { eventos: health.length, tratamientos_con_retiro_activo: healthOpen.length },
      inventario: { movimientos: inventory.length }
    };
  },

  money: function (value) {
    const n = Number(value) || 0;
    const abs = Math.abs(n).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (n < 0 ? '-S/ ' : 'S/ ') + abs;
  },

  todayISO: function () {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  },

  dateOffset: function (days) {
    const d = new Date(Date.now() + days * 86400000);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  },

  // ------------------------------------------------- local fallback engine
  localAnswer: function (question) {
    const q = question.toLowerCase();
    const ctx = this.buildContext();
    const hato = ctx.hato || { total: 0, porEstado: {} };
    const leche = ctx.leche || {};
    const eco = ctx.economia || {};
    const repro = ctx.reproduccion || { partos_proximos_30_dias: [] };

    const has = words => words.some(word => q.includes(word));

    if (has(['hola', 'buenas', 'qué tal', 'que tal'])) {
      return 'Hola. Puedo contarte cómo va tu hato con los datos que ya registraste. Prueba con «¿cómo va mi hato hoy?».';
    }

    if (has(['cuántas', 'cuantas', 'animales', 'cabras', 'hato', 'resumen', 'cómo va', 'como va'])) {
      const estados = Object.keys(hato.porEstado)
        .map(status => status + ': ' + hato.porEstado[status])
        .join(', ');
      if (hato.total === 0) {
        return 'Todavía no tienes animales registrados. Ve a «Ficha Individual» y usa «+ Nuevo Animal» para empezar.';
      }
      return 'Tu hato tiene ' + hato.total + ' animales' + (estados ? ' (' + estados + ')' : '') +
        '. Hoy llevas ' + leche.hoy_litros + ' L de leche y en los últimos 7 días ' + leche.ultimos_7_dias_litros + ' L.';
    }

    if (has(['leche', 'litros', 'producción', 'produccion', 'ordeño', 'ordeno'])) {
      if (!leche.mes_litros) {
        return 'Aún no hay pesajes este mes. Registra uno en «Seguimiento Leche» con «+ Pesaje de Leche Diario».';
      }
      return 'Leche: hoy ' + leche.hoy_litros + ' L, últimos 7 días ' + leche.ultimos_7_dias_litros +
        ' L y ' + leche.mes_litros + ' L en el mes. A S/ ' + Number(leche.precio_por_litro).toFixed(2) +
        '/L eso son ' + this.money(eco.ingreso_leche_mes) + ' de ingreso.';
    }

    if (has(['costo', 'costos', 'gasto', 'margen', 'rentabilidad', 'plata', 'dinero', 'soles'])) {
      return 'Este mes: costos ' + this.money(eco.costos_mes) + ', ingreso por leche ' + this.money(eco.ingreso_leche_mes) +
        ' y margen ' + this.money(eco.margen_mes) + '. El detalle está en «Rentabilidad y Costos».' +
        (eco.costos_mes === 0 ? ' Todavía no registras costos, así que el margen es solo el ingreso.' : '');
    }

    if (has(['parto', 'partos', 'parir', 'cría', 'cria', 'gestación', 'gestacion'])) {
      const list = repro.partos_proximos_30_dias || [];
      if (!list.length) return 'No hay partos proyectados en los próximos 30 días según los servicios registrados.';
      return 'Partos en los próximos 30 días: ' +
        list.map(item => item.tag + ' (' + item.fecha + ', en ' + item.dias + ' días)').join('; ') + '.';
    }

    if (has(['precio', 'litro', 'cuánto vale', 'cuanto vale'])) {
      return 'El precio configurado es S/ ' + Number(leche.precio_por_litro).toFixed(2) +
        ' por litro. Puedes cambiarlo en «Rentabilidad y Costos», en la tarjeta «Ingreso Leche / Cabeza / Mes».';
    }

    if (has(['sanidad', 'vacuna', 'retiro', 'tratamiento', 'enfermo'])) {
      return 'Tienes ' + (ctx.sanidad ? ctx.sanidad.eventos : 0) + ' eventos sanitarios registrados, ' +
        (ctx.sanidad ? ctx.sanidad.tratamientos_con_retiro_activo : 0) + ' con retiro activo. ' +
        'Para signos clínicos concretos, consulta con tu veterinario.';
    }

    if (has(['ayuda', 'qué puedes', 'que puedes', 'cómo funciona', 'como funciona'])) {
      return 'Con tus datos puedo responder por el hato, la leche, los costos, los partos y la sanidad. ' +
        'Para preguntas abiertas (por ejemplo «¿me conviene subir el concentrado?») pregúntame con tus palabras: uso la IA de CAPRIMAX.';
    }

    return 'Con la información registrada puedo responder sobre el hato, la leche, los costos y los partos. ' +
      'También puedo ayudarte con preguntas abiertas usando la IA de CAPRIMAX.';
  },

  // ------------------------------------------------------------------ icons
  iconSparkles: function (size) {
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3z"/>' +
      '<path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z"/></svg>';
  },

  iconArrow: function () {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/>' +
      '<polyline points="12 5 19 12 12 19"/></svg>';
  }
};

document.addEventListener('DOMContentLoaded', () => {
  // Only on the platform (needs the data engine and an authenticated session)
  if (!window.CaprimaxPlatform) return;
  CaprimaxAssistant.init();
});

window.CaprimaxAssistant = CaprimaxAssistant;
