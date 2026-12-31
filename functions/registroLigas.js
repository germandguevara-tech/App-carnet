// Registro de cambios de la app de ligas: quién cambió qué y cuándo.
//
// Cada vez que se crea, cambia o borra algo adentro de ligas/{liga}/... (partidos, zonas,
// jugadores, sanciones, llaves...), esta función guarda una entrada en ligas_registro:
//
//   ligas_registro/{auto}
//     { ligaId, temporadaId, competenciaId, zonaId, categoriaId, ruta, tipo, accion,
//       titulo, cambios: ["Resultado: 2-1 → 3-1", "+ amarilla a Ruiz, Ana (Club Sur)"],
//       antes: {...}, despues: {...},          // solo los campos que cambiaron
//       quienUid, quienNombre, cuando, vence }  // vence: se borra sola al año (TTL)
//
// Quién hizo el cambio lo informa Firebase (no lo manda el panel), así que no se puede
// falsear ni saltear. Solo esta función escribe ligas_registro.

const { onDocumentWrittenWithAuthContext } = require("firebase-functions/v2/firestore");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");

const DURACION_MS = 365 * 24 * 60 * 60 * 1000;   // un año
const MAX_JSON = 1500;                             // tope por campo guardado en antes/despues

// Campos que no cuentan como cambio. Los datos privados de los jugadores (ver
// jugadoresLigas.js) tampoco se guardan acá: el registro lo leen todos los usuarios de la liga.
const IGNORAR = new Set(["modificadoPor", "modificadoEn", "actualizadoEn", "dni", "fechaNacimiento", "jugadorDni", "personaId", "jugadorPersona"]);

// Colecciones que no se registran (las escribe el servidor)
const NO_REGISTRAR = new Set(["resumenPartidos"]);

const NOMBRE_TIPO = {
  liga: "liga", temporadas: "temporada", competencias: "competencia", zonas: "zona",
  clubes: "club", categorias: "categoría", partidos: "partido", jugadores: "jugador",
  suspensiones: "sanción", cruces: "cruce", ramas: "llave", fases: "fase",
  playoffCopas: "copa", playoffCategorias: "play off",
};

const TIPO_TARJETA = { amarilla: "amarilla", roja: "roja", azul: "azul", doble_amarilla: "doble amarilla" };

// "ligas/L/temporadas/t/competencias/c/zonas/z/categorias/cat/partidos/p" -> ids y tipo
function leerRuta(ruta) {
  const s = ruta.split("/");
  const ids = {};
  for (let i = 2; i + 1 < s.length; i += 2) ids[s[i]] = s[i + 1];
  const coleccion = s.length > 2 ? s[s.length - 2] : "liga";
  // La categoría de una zona (zonas/z/categorias/cat) es la misma de la competencia
  return {
    ligaId: s[1],
    temporadaId: ids.temporadas || "",
    competenciaId: ids.competencias || "",
    zonaId: ids.zonas || "",
    categoriaId: ids.categorias || ids.playoffCategorias || "",
    coleccion,
    tipo: NOMBRE_TIPO[coleccion] || coleccion,
  };
}

function igual(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function recortar(v) {
  if (v === undefined) return null;
  if (v instanceof Timestamp) return v.toDate().toISOString();
  const j = JSON.stringify(v);
  if (j === undefined) return null;
  return j.length > MAX_JSON ? `${j.slice(0, MAX_JSON)}… (recortado)` : v;
}

function camposCambiados(a, b) {
  const claves = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...claves].filter(k => !IGNORAR.has(k) && !igual(a?.[k], b?.[k])).sort();
}

function valorCorto(v) {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "sí" : "no";
  if (typeof v === "number" || typeof v === "string") return String(v).slice(0, 60);
  return null; // listas y objetos: solo se nombra el campo
}

function nombreDoc(d) {
  if (!d) return "";
  if (d.apellido || d.nombre) return [d.apellido, d.nombre].filter(Boolean).join(", ");
  return d.titulo || d.label || "";
}

// ── Partidos ─────────────────────────────────────────────────────────────────

function marcador(d) {
  if (!d) return "—";
  if (d.perdidoAmbos) return "perdido para ambos";
  if (!d.jugado && (d.golesLocal === null || d.golesLocal === undefined)) return "sin jugar";
  return `${d.golesLocal ?? "-"}-${d.golesVisitante ?? "-"}${d.jugado ? "" : " (sin marcar jugado)"}`;
}

function contar(lista, clave) {
  const m = new Map();
  for (const x of lista || []) {
    const k = clave(x);
    m.set(k, (m.get(k) || 0) + (Number(x.cantidad) || 1));
  }
  return m;
}

function cambiosPartido(a, b, equipo) {
  const out = [];
  if (!igual(marcador(a), marcador(b))) out.push(`Resultado: ${marcador(a)} → ${marcador(b)}`);

  // Goles: por jugador y equipo
  const ga = contar(a?.goles, g => `${g.nombre}|${g.equipo}`);
  const gb = contar(b?.goles, g => `${g.nombre}|${g.equipo}`);
  for (const k of new Set([...ga.keys(), ...gb.keys()])) {
    const [nombre, eq] = k.split("|");
    const antes = ga.get(k) || 0, despues = gb.get(k) || 0;
    if (antes === despues) continue;
    const quien = `${nombre} (${equipo(eq)})`;
    if (!antes) out.push(`+ ${despues === 1 ? "gol" : `${despues} goles`} de ${quien}`);
    else if (!despues) out.push(`− ${antes === 1 ? "gol" : `${antes} goles`} de ${quien}`);
    else out.push(`Goles de ${quien}: ${antes} → ${despues}`);
  }

  // Tarjetas: por jugador, equipo y tipo
  const ta = contar((a?.tarjetas || []).map(t => ({ ...t, cantidad: 1 })), t => `${t.nombre}|${t.equipo}|${t.tipo}`);
  const tb = contar((b?.tarjetas || []).map(t => ({ ...t, cantidad: 1 })), t => `${t.nombre}|${t.equipo}|${t.tipo}`);
  for (const k of new Set([...ta.keys(), ...tb.keys()])) {
    const [nombre, eq, tipo] = k.split("|");
    const dif = (tb.get(k) || 0) - (ta.get(k) || 0);
    const t = TIPO_TARJETA[tipo] || tipo;
    for (let i = 0; i < Math.abs(dif); i++) out.push(`${dif > 0 ? "+" : "−"} ${t} a ${nombre} (${equipo(eq)})`);
  }

  // Refuerzos
  const ra = new Set((a?.refuerzos || []).map(r => [r.apellido, r.nombre].filter(Boolean).join(", ") || r.docId));
  const rb = new Set((b?.refuerzos || []).map(r => [r.apellido, r.nombre].filter(Boolean).join(", ") || r.docId));
  for (const r of rb) if (!ra.has(r)) out.push(`+ refuerzo ${r}`);
  for (const r of ra) if (!rb.has(r)) out.push(`− refuerzo ${r}`);

  // El resto de los campos, por nombre
  out.push(...cambiosGenericos(a, b, PROPIOS_PARTIDO));
  return out;
}

// ── Cualquier documento ─────────────────────────────────────────────────────

const PROPIOS_PARTIDO = ["jugado", "golesLocal", "golesVisitante", "perdidoAmbos", "goles", "tarjetas", "refuerzos"];

// Nombres para mostrar de los campos más comunes (el resto va con su nombre interno)
const ETIQUETA = {
  nombre: "Nombre", apellido: "Apellido", dni: "DNI", fotoUrl: "Foto", logoUrl: "Logo",
  fecha: "Día", horario: "Horario", hora: "Horario", cancha: "Cancha", jornada: "Fecha",
  publicado: "Fixture publicado", activa: "Activa", orden: "Orden",
  sanciones: "Descuentos de puntos", tablaGeneralSanciones: "Descuentos de puntos (tabla general)",
  tablaAcumuladaSanciones: "Descuentos de puntos (tabla acumulada)",
  clubesParticipantes: "Clubes participantes", categoriasParticipantes: "Categorías participantes",
  puntosPorVictoria: "Puntos por victoria", puntosPorEmpate: "Puntos por empate",
  clubId: "Club", categoriaId: "Categoría", fechasSuspension: "Fechas de suspensión",
  cumplidas: "Fechas cumplidas", partidos: "Partidos", fixtureBase: "Fixture",
};

function cambiosGenericos(a, b, excluir = []) {
  return camposCambiados(a, b).filter(k => !excluir.includes(k)).map(k => {
    const va = valorCorto(a?.[k]), vb = valorCorto(b?.[k]);
    const campo = ETIQUETA[k] || k;
    return va !== null && vb !== null ? `${campo}: ${va} → ${vb}` : `Cambió: ${campo}`;
  });
}

// ── Nombres (con caché por ejecución) ───────────────────────────────────────

async function nombreDe(db, ruta, cache) {
  if (!ruta) return "";
  if (!cache.has(ruta)) {
    cache.set(ruta, db.doc(ruta).get().then(s => (s.exists ? s.data().nombre || "" : "")).catch(() => ""));
  }
  return cache.get(ruta);
}

async function quienFue(db, event) {
  const uid = event.authId || "";
  if (event.authType === "service_account") return { quienUid: "", quienNombre: "Sistema" };
  if (!uid || uid.includes("@")) return { quienUid: "", quienNombre: "No se sabe" };
  const [u, l] = await Promise.all([
    db.doc(`Usuarios/${uid}`).get(),
    db.doc(`ligas_usuarios/${uid}`).get(),
  ]);
  if (u.exists && String(u.data().rol || u.data().Rol || "").toLowerCase() === "admin") {
    return { quienUid: uid, quienNombre: "Admin" };
  }
  if (l.exists) return { quienUid: uid, quienNombre: l.data().nombre || l.data().usuario || "Usuario" };
  return { quienUid: uid, quienNombre: "Usuario sin registro" };
}

// ── La función ───────────────────────────────────────────────────────────────

async function armarEntrada(db, ruta, a, b, quien) {
  const r = leerRuta(ruta);
  if (NO_REGISTRAR.has(r.coleccion)) return null;

  const campos = camposCambiados(a, b);
  if (a && b && campos.length === 0) return null; // solo cambiaron campos de control

  const accion = !a ? "creó" : !b ? "borró" : "cambió";
  const d = b || a;
  const cache = new Map();
  const base = `ligas/${r.ligaId}/temporadas/${r.temporadaId}/competencias/${r.competenciaId}`;

  let titulo, cambios;
  if (r.coleccion === "partidos" || r.coleccion === "cruces") {
    const club = async (id, nombre) => nombre || (id && r.competenciaId ? await nombreDe(db, `${base}/clubes/${id}`, cache) : "") || "?";
    const [local, visitante, cat] = await Promise.all([
      club(d.localId, d.localNombre),
      club(d.visitanteId, d.visitanteNombre),
      r.categoriaId && r.competenciaId ? nombreDe(db, `${base}/categorias/${r.categoriaId}`, cache) : "",
    ]);
    const fecha = d.jornada ? `Fecha ${d.jornada}` : "";
    titulo = `${local} vs ${visitante}${[fecha, cat].filter(Boolean).length ? ` (${[fecha, cat].filter(Boolean).join(", ")})` : ""}`;
    const equipo = eq => (eq === "local" ? local : eq === "visitante" ? visitante : eq || "?");
    cambios = accion === "cambió" ? cambiosPartido(a, b, equipo) : [];
  } else {
    titulo = nombreDoc(d) || (r.coleccion === "liga" ? r.ligaId : "");
    cambios = accion === "cambió" ? cambiosGenericos(a, b) : [];
  }

  return {
    ligaId: r.ligaId,
    temporadaId: r.temporadaId,
    competenciaId: r.competenciaId,
    zonaId: r.zonaId,
    categoriaId: r.categoriaId,
    ruta,
    tipo: r.tipo,
    accion,
    titulo,
    cambios,
    antes: a ? Object.fromEntries(campos.map(k => [k, recortar(a[k])])) : null,
    despues: b ? Object.fromEntries(campos.map(k => [k, recortar(b[k])])) : null,
    ...quien,
    cuando: FieldValue.serverTimestamp(),
    vence: Timestamp.fromMillis(Date.now() + DURACION_MS),
  };
}

const registrarCambioLigas = onDocumentWrittenWithAuthContext("ligas/{ligaId}/{resto=**}", async (event) => {
  const a = event.data?.before?.exists ? event.data.before.data() : null;
  const b = event.data?.after?.exists ? event.data.after.data() : null;
  const ruta = (event.data?.after || event.data?.before)?.ref?.path || event.document;
  if (!ruta) return;
  const db = getFirestore();
  // Antes de buscar quién fue, ver si hay algo para registrar
  const r = leerRuta(ruta);
  if (NO_REGISTRAR.has(r.coleccion)) return;
  if (a && b && camposCambiados(a, b).length === 0) return;
  // La copia de un interzonal a la otra zona la hace la función copiarInterzonal: el cambio
  // ya quedó registrado con su autor en la zona donde se cargó
  if (event.authType === "service_account" && (b || a)?.esInterzonal) return;
  // Lo que se borra dentro de un borrado grande (zona, competencia...) ya quedó en una sola
  // entrada que escribe la función borrarLigas
  if (a && !b && await require("./borrarLigas").seEstaBorrando(db, ruta, a)) return;
  const entrada = await armarEntrada(db, ruta, a, b, await quienFue(db, event));
  if (entrada) await db.collection("ligas_registro").add(entrada);
});

// Cambios de DNI o nacimiento de un jugador: se anota que cambió, sin el dato
const registrarPrivadoLigas = onDocumentWrittenWithAuthContext("ligas_jugadores/{jugadorId}", async (event) => {
  const a = event.data?.before?.exists ? event.data.before.data() : null;
  const b = event.data?.after?.exists ? event.data.after.data() : null;
  if (!a || !b || event.authType === "service_account") return;
  const cambios = [["dni", "DNI"], ["fechaNacimiento", "Fecha de nacimiento"]].filter(([k]) => (a[k] || "") !== (b[k] || "")).map(([, n]) => `Cambió: ${n}`);
  if (!cambios.length) return;
  const db = getFirestore();
  const ruta = `ligas/${b.ligaId}/jugadores/${event.params.jugadorId}`;
  const ficha = (await db.doc(ruta).get()).data() || {};
  await db.collection("ligas_registro").add({
    ligaId: b.ligaId, temporadaId: ficha.temporadaId || "", competenciaId: b.competenciaId || "", zonaId: "", categoriaId: "",
    ruta, tipo: leerRuta(ruta).tipo, accion: "cambió", titulo: nombreDoc(ficha), cambios, antes: null, despues: null,
    ...(await quienFue(db, event)), cuando: FieldValue.serverTimestamp(), vence: Timestamp.fromMillis(Date.now() + DURACION_MS),
  });
});

module.exports = { registrarCambioLigas, registrarPrivadoLigas, _test: { leerRuta, armarEntrada, cambiosPartido, cambiosGenericos, quienFue } };
