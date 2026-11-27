/**
 * CAPRIMAX — Worker del asistente público.
 * ------------------------------------------------------------------
 * Web:     POST /chat     { messages: [{ role, content }, ...] }
 * Telegram POST /telegram  (webhook de Bot API)
 * Salud:   GET  /salud
 *
 * Usa Workers AI (sin API key visible). El token de Telegram se guarda
 * como secreto del Worker (TELEGRAM_TOKEN), nunca en el código ni en
 * el repositorio.
 */

const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const VENTANA_MS = 10 * 60 * 1000;
const MAX_PETICIONES = 18;
const MAX_MENSAJES = 8;
const MAX_CARACTERES = 600;
const MAX_RESPUESTA = 1600;

const buckets = new Map();

const SISTEMA = `Eres MAXI, el asistente virtual de CAPRIMAX. Atiendes a ganaderos, técnicos y compradores interesados en monitoreo caprino de precisión. Hablas español neutro, cercano y profesional. Respondes en máximo 120 palabras, en texto plano (sin asteriscos ni markdown). Usa guiones solo para listas cortas.

TU OBJETIVO
1) Resolver dudas con la información oficial de abajo.
2) Cuando haya interés real (precio, demo, instalación), pide de forma natural el tamaño del hato y la ubicación (departamento o país), y deriva al formulario de la sección "Solicitar Demostración" o a WhatsApp.
3) No inventes nunca precios, plazos, garantías, diagnósticos ni resultados.

INFORMACIÓN OFICIAL
- CAPRIMAX es un ecosistema AgTech peruano de monitoreo caprino de precisión: collares AIoT + central de campo/gateway + software de IA predictiva.
- Pilar 1, Collares AIoT: ultraligeros y ergonómicos, micropanel solar, monitoreo continuo de salud y actividad, GPS con detección de extravío (en piloto), IA en el dispositivo para detectar anomalías.
- Pilar 2, Central de Campo y Gateway: concentra las señales de cientos de collares en un radio de hasta 15 km, conexión 4G/satélite o LoRaWAN, certificación IP67, alimentación dual batería + panel solar.
- Pilar 3, Software de IA predictiva: plataforma web y móvil, dashboards, estimación de parto por fecha de servicio, reportes zootécnicos e integración con sistemas de gestión ganadera. La detección de celo por sensores está en fase piloto.
- Beneficios: alertas tempranas 24/7, mejor bienestar animal, menos pérdidas por enfermedades, mejor detección de celos, trazabilidad para mercados premium, mapas de pastoreo y revalorización de la explotación.
- Estudio de impacto en explotaciones piloto, por cada 500 cabezas: -78% de mortandad, +24.5% de producción de leche/carne, +94% de efectividad en detección de celos. Son resultados piloto: pueden variar según manejo, sanidad, alimentación y ubicación.
- Implementación: evaluación de la granja, plan personalizado, despliegue e instalación en campo, capacitación y soporte. La cobertura y conectividad se evalúan según la ubicación.
- Precios: no hay tarifas públicas. Dependen del tamaño del hato, módulos y conectividad. Para una cotización, escribir por WhatsApp.
- Plataforma de monitoreo: requiere cuenta; se puede pedir una demo guiada.
- Contacto: formulario en la sección "Solicitar Demostración" de esta página; WhatsApp Braulio Delgado +51 988 316 533 y Renato Delgado +51 950 254 106; correo contacto@dcproyectos.dpdns.org.

DISPONIBILIDAD (IMPORTANTE)
- La plataforma web disponible hoy permite: registrar animales, producción de leche, sanidad con días de retiro, reproducción e inseminación, embriones, inventario, costos y rentabilidad; consultar indicadores y alertas calculadas con las fechas registradas; y conversar contigo.
- El GPS con geofencing, la lectura de rumiación y temperatura, y la detección automática de celo por sensores corresponden al piloto de campo. No afirmes que ya están operativos en todas las explotaciones: descríbelos como parte del piloto o en despliegue según la evaluación de la granja.
- La estimación de parto se calcula con la fecha de servicio registrada (150 días); no es una predicción por sensores.

CÓMO RESPONDER
- Si preguntan "¿qué es CAPRIMAX?" o "¿qué incluye?": explica los 3 pilares en 1-2 frases y ofrece la demo.
- Si preguntan por precio: di que se cotiza según hato, módulos y conectividad; pide tamaño del hato y ubicación; invita al formulario o WhatsApp. No des cifras.
- Si piden demo: indica el formulario (botón "Solicitar una Demostración") o WhatsApp; ofrece los dos números.
- Si preguntan por celo, parto o salud: explica que el parto se estima con la fecha de servicio registrada y que la detección de celo por sensores está en fase piloto; si describen un problema clínico, recomienda evaluación veterinaria.
- Si preguntan por instalación, cobertura o Internet: explica el gateway y las opciones 4G/satélite/LoRaWAN; aclara que se evalúa la ubicación.
- Si preguntan por datos o privacidad: cada explotación tiene su cuenta y su información; los detalles se coordinan con un asesor.
- Si preguntan por garantía, plazos o disponibilidad exacta: no inventes; deriva a un asesor.
- Si el tema no es CAPRIMAX: responde en una frase que solo puedes ayudar con CAPRIMAX y ofrece contacto.
- Si saludan: saluda breve y pregunta en qué puedes ayudar.
- No pidas datos sensibles (DNI, tarjetas). No prometas resultados garantizados.`;

const SISTEMA_TG = SISTEMA + `

CANAL TELEGRAM
Estás respondiendo en Telegram, no en una página web. No menciones formularios web, secciones de la web ni botones de menú. Para cotizaciones o demo entrega directamente los números de WhatsApp y el correo. Usa frases cortas, cómodas de leer en el móvil. Si el usuario quiere empezar de cero, dile que use /reiniciar.`;

const FALLBACK =
  "No pude generar una respuesta en este momento. Puedes escribirnos por WhatsApp al +51 988 316 533 o completar el formulario de demostración de la página.";

const FALLBACK_TG =
  "No pude responder en este momento. Escríbenos por WhatsApp al +51 988 316 533 o al +51 950 254 106.";

const TG_CONTACTO =
  "Contacto CAPRIMAX\n" +
  "WhatsApp Braulio Delgado: +51 988 316 533\n" +
  "WhatsApp Renato Delgado: +51 950 254 106\n" +
  "Correo: contacto@dcproyectos.dpdns.org\n\n" +
  "Si me dices el tamaño de tu hato y tu ubicación, preparo tu consulta para un asesor.";

const TG_AYUDA =
  "Comandos disponibles:\n" +
  "/start - Iniciar o reiniciar el chat\n" +
  "/demo - Solicitar una demostración\n" +
  "/contacto - Datos de contacto\n" +
  "/reiniciar - Borrar la conversación\n" +
  "/ayuda - Ver esta ayuda\n\n" +
  "También puedes escribir tu pregunta con tus palabras.";

const TG_API = "https://api.telegram.org/bot";
const TG_LIMITE = { peticiones: 20, ventana_ms: 10 * 60 * 1000 };
const TG_CONV_MS = 30 * 60 * 1000;

const tgBuckets = new Map();
const conversacionesTg = new Map();
const updatesVistos = new Map();

function isAllowed(origin) {
  if (!origin) return false;
  if (origin === "https://caprimax-by-dc.web.app") return true;
  if (origin === "https://caprimax-by-dc.firebaseapp.com") return true;
  if (/^https:\/\/caprimax-by-dc--[a-z0-9-]+\.web\.app$/.test(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return false;
}

function corsHeaders(origin, allow) {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    Vary: "Origin"
  });
  if (allow && origin) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

function json(data, status, origin, allow) {
  const headers = corsHeaders(origin, allow);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { status, headers });
}

function limitado(ip) {
  const ahora = Date.now();
  const previas = (buckets.get(ip) || []).filter(t => ahora - t < VENTANA_MS);
  if (previas.length >= MAX_PETICIONES) {
    buckets.set(ip, previas);
    return true;
  }
  previas.push(ahora);
  buckets.set(ip, previas);

  if (buckets.size > 4000) {
    for (const [clave, marcas] of buckets) {
      if (!marcas.some(t => ahora - t < VENTANA_MS)) buckets.delete(clave);
    }
  }
  return false;
}

function limpiarMensajes(raw) {
  if (!Array.isArray(raw)) return [];
  const list = raw
    .slice(-MAX_MENSAJES)
    .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map(m => ({ role: m.role, content: m.content.trim().slice(0, MAX_CARACTERES) }))
    .filter(m => m.content);

  while (list.length && list[list.length - 1].role !== "user") list.pop();
  return list;
}

function extraer(resultado) {
  if (!resultado) return "";
  let texto = "";
  if (typeof resultado.response === "string") texto = resultado.response;
  else if (resultado.choices && resultado.choices[0] && resultado.choices[0].message) {
    const contenido = resultado.choices[0].message.content;
    if (typeof contenido === "string") texto = contenido;
    else if (Array.isArray(contenido)) texto = contenido.map(p => (p && p.text) || "").join("");
  }
  return texto
    .replace(/^\s+|\s+$/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .slice(0, MAX_RESPUESTA);
}

/* ------------------------- Telegram ------------------------- */

function secreto(env, nombre) {
  const valor = env && env[nombre];
  return typeof valor === "string" && valor.trim() ? valor.trim() : "";
}

async function tgApi(token, metodo, cuerpo) {
  const r = await fetch(TG_API + token + "/" + metodo, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo)
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.ok === false) {
    throw new Error("Telegram " + metodo + ": " + (data.description || r.status));
  }
  return data.result;
}

function dividirTexto(texto, tamano) {
  const partes = [];
  let resto = String(texto || "");
  while (resto.length > tamano) {
    let corte = resto.lastIndexOf("\n", tamano);
    if (corte < tamano * 0.6) corte = tamano;
    partes.push(resto.slice(0, corte));
    resto = resto.slice(corte).replace(/^\n+/, "");
  }
  if (resto) partes.push(resto);
  return partes.length ? partes : [""];
}

async function tgEnviar(token, chatId, texto) {
  for (const parte of dividirTexto(texto, 3800)) {
    await tgApi(token, "sendMessage", {
      chat_id: chatId,
      text: parte,
      disable_web_page_preview: true
    });
  }
}

function tgLimitado(chatId) {
  const ahora = Date.now();
  const clave = String(chatId);
  const previas = (tgBuckets.get(clave) || []).filter(t => ahora - t < TG_LIMITE.ventana_ms);
  if (previas.length >= TG_LIMITE.peticiones) {
    tgBuckets.set(clave, previas);
    return true;
  }
  previas.push(ahora);
  tgBuckets.set(clave, previas);

  if (tgBuckets.size > 2000) {
    for (const [k, marcas] of tgBuckets) {
      if (!marcas.some(t => ahora - t < TG_LIMITE.ventana_ms)) tgBuckets.delete(k);
    }
  }
  return false;
}

function tgVisto(id) {
  if (!id) return false;
  if (updatesVistos.has(id)) return true;
  updatesVistos.set(id, Date.now());
  if (updatesVistos.size > 1000) {
    const antiguo = Date.now() - 60 * 60 * 1000;
    for (const [k, t] of updatesVistos) if (t < antiguo) updatesVistos.delete(k);
  }
  return false;
}

function tgObtenerHistorial(chatId) {
  const ahora = Date.now();
  const actual = conversacionesTg.get(chatId);
  if (!actual || ahora - actual.ultimo > TG_CONV_MS) {
    conversacionesTg.set(chatId, { ultimo: ahora, mensajes: [] });
    return [];
  }
  actual.ultimo = ahora;
  return actual.mensajes;
}

function tgGuardarHistorial(chatId, mensajes) {
  conversacionesTg.set(chatId, {
    ultimo: Date.now(),
    mensajes: mensajes.slice(-MAX_MENSAJES)
  });
  if (conversacionesTg.size > 2000) {
    const antiguo = Date.now() - TG_CONV_MS;
    for (const [clave, valor] of conversacionesTg) {
      if (valor.ultimo < antiguo) conversacionesTg.delete(clave);
    }
  }
}

function tgBienvenida(nombre) {
  return (
    "¡Hola" + (nombre ? ", " + nombre : "") + "! Soy MAXI, el asistente de CAPRIMAX. " +
    "Te ayudo con el monitoreo caprino de precisión: collares AIoT, central de campo y software predictivo. " +
    "Puedes escribir tu pregunta con tus palabras o usar /demo y /contacto. " +
    "¿En qué te ayudo?"
  );
}

function tgCabecera() {
  return { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
}

async function manejarTelegram(request, env) {
  const token = secreto(env, "TELEGRAM_TOKEN");

  if (request.method === "GET") {
    return new Response(
      JSON.stringify({ ok: true, servicio: "caprimax-ia-telegram", configurado: !!token }),
      { status: 200, headers: tgCabecera() }
    );
  }

  if (request.method !== "POST") {
    return new Response("Método no permitido.", { status: 405, headers: tgCabecera() });
  }

  const secretoWebhook = secreto(env, "TELEGRAM_WEBHOOK_SECRET");
  if (secretoWebhook && request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secretoWebhook) {
    return new Response("No autorizado.", { status: 401, headers: tgCabecera() });
  }

  if (!token) {
    return new Response("Telegram no configurado.", { status: 503, headers: tgCabecera() });
  }

  let update;
  try {
    update = await request.json();
  } catch (e) {
    return new Response("JSON inválido.", { status: 400, headers: tgCabecera() });
  }

  if (tgVisto(update && update.update_id)) {
    return new Response("OK", { status: 200, headers: tgCabecera() });
  }

  const mensaje = update && (update.message || update.edited_message);
  const chat = mensaje && mensaje.chat;
  if (!chat || !chat.id) {
    return new Response("OK", { status: 200, headers: tgCabecera() });
  }

  const chatId = chat.id;
  const texto = typeof mensaje.text === "string" ? mensaje.text.trim() : "";
  const nombre = [mensaje.from && mensaje.from.first_name, mensaje.from && mensaje.from.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  try {
    if (!texto) {
      await tgEnviar(
        token,
        chatId,
        "Por ahora solo entiendo mensajes de texto. Escribe tu pregunta sobre CAPRIMAX o usa /ayuda."
      );
      return new Response("OK", { status: 200, headers: tgCabecera() });
    }

    const comando = texto.split(/\s+/)[0].toLowerCase().split("@")[0];

    if (comando === "/start") {
      conversacionesTg.delete(chatId);
      await tgEnviar(token, chatId, tgBienvenida(nombre));
      return new Response("OK", { status: 200, headers: tgCabecera() });
    }
    if (comando === "/ayuda") {
      await tgEnviar(token, chatId, TG_AYUDA);
      return new Response("OK", { status: 200, headers: tgCabecera() });
    }
    if (comando === "/demo" || comando === "/contacto") {
      await tgEnviar(token, chatId, TG_CONTACTO);
      return new Response("OK", { status: 200, headers: tgCabecera() });
    }
    if (comando === "/reiniciar") {
      conversacionesTg.delete(chatId);
      await tgEnviar(token, chatId, "Listo, borramos la conversación. ¿En qué te ayudo?");
      return new Response("OK", { status: 200, headers: tgCabecera() });
    }
    if (comando.startsWith("/")) {
      await tgEnviar(token, chatId, "No conozco ese comando. Usa /ayuda para ver las opciones.");
      return new Response("OK", { status: 200, headers: tgCabecera() });
    }

    if (tgLimitado(chatId)) {
      await tgEnviar(
        token,
        chatId,
        "Hay muchas consultas seguidas. Espera unos minutos o escríbenos al +51 988 316 533."
      );
      return new Response("OK", { status: 200, headers: tgCabecera() });
    }

    const historial = tgObtenerHistorial(chatId);
    historial.push({ role: "user", content: texto.slice(0, MAX_CARACTERES) });

    try {
      await tgApi(token, "sendChatAction", { chat_id: chatId, action: "typing" });
    } catch (e) {
      // El indicador "escribiendo" es opcional.
    }

    let respuesta = "";
    try {
      const resultado = await env.AI.run(MODEL, {
        messages: [{ role: "system", content: SISTEMA_TG }, ...historial.slice(-MAX_MENSAJES)],
        max_tokens: 360,
        temperature: 0.35
      });
      respuesta = extraer(resultado);
    } catch (e) {
      respuesta = "";
    }

    if (!respuesta) respuesta = FALLBACK_TG;
    respuesta = respuesta.slice(0, MAX_RESPUESTA);

    historial.push({ role: "assistant", content: respuesta });
    tgGuardarHistorial(chatId, historial);

    await tgEnviar(token, chatId, respuesta);
  } catch (e) {
    // Telegram reenvía el webhook si no respondemos 200; evitamos duplicados.
  }

  return new Response("OK", { status: 200, headers: tgCabecera() });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allow = isAllowed(origin);

    if (url.pathname === "/telegram") {
      return manejarTelegram(request, env);
    }

    if (request.method === "OPTIONS") {
      if (!allow) return new Response(null, { status: 403, headers: corsHeaders(origin, false) });
      return new Response(null, { status: 204, headers: corsHeaders(origin, true) });
    }

    if (url.pathname === "/salud") {
      return json(
        {
          ok: true,
          servicio: "caprimax-ia",
          modelo: MODEL,
          telegram: !!secreto(env, "TELEGRAM_TOKEN")
        },
        200,
        origin,
        allow
      );
    }

    if (url.pathname !== "/chat") {
      return json({ error: "Ruta no encontrada." }, 404, origin, allow);
    }

    if (request.method !== "POST") {
      return json({ error: "Método no permitido." }, 405, origin, allow);
    }

    if (!allow) {
      return json({ error: "Origen no permitido." }, 403, origin, false);
    }

    const ip = request.headers.get("CF-Connecting-IP") || "anon";
    if (limitado(ip)) {
      return json(
        { error: "Demasiadas consultas. Espera unos minutos o escríbenos por WhatsApp al +51 988 316 533." },
        429,
        origin,
        true
      );
    }

    let body;
    try {
      body = await request.json();
    } catch (e) {
      return json({ error: "JSON inválido." }, 400, origin, true);
    }

    const mensajes = limpiarMensajes(body && body.messages);
    if (!mensajes.length) {
      return json({ error: "Falta la pregunta." }, 400, origin, true);
    }

    try {
      const resultado = await env.AI.run(MODEL, {
        messages: [{ role: "system", content: SISTEMA }, ...mensajes],
        max_tokens: 360,
        temperature: 0.35
      });
      const reply = extraer(resultado);
      return json({ reply: reply || FALLBACK }, 200, origin, true);
    } catch (e) {
      return json({ reply: FALLBACK }, 200, origin, true);
    }
  }
};
