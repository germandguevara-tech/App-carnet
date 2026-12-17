const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

initializeApp();

exports.cambiarPasswordUsuario = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Debes estar autenticado");
  }

  const db = getFirestore();
  const snap = await db.collection("Usuarios")
    .where("uid", "==", request.auth.uid)
    .limit(1)
    .get();

  if (snap.empty || snap.docs[0].data().rol !== "admin") {
    throw new HttpsError("permission-denied", "No autorizado");
  }

  const { uid, nuevaPassword } = request.data;
  if (!uid || !nuevaPassword || nuevaPassword.length < 6) {
    throw new HttpsError("invalid-argument", "Datos inválidos");
  }

  await getAuth().updateUser(uid, { password: nuevaPassword });
  return { ok: true };
});

// =====================================================================
// Formularios públicos de inscripción y reinscripción (sin sesión).
// Hacen los controles y guardan en el servidor, para que la base de datos
// no tenga que aceptar lecturas ni escrituras sin sesión.
// Las reglas son las mismas que src/utils/inscripcion.js.
// =====================================================================

const MSJ_OTRO_CLUB = "Este jugador ya está inscripto en otro club";
const MSJ_SIN_PASES = "Este jugador estuvo inscripto en otro club y este torneo no permite pases";

function texto(v, max = 80) {
  return String(v ?? "").trim().slice(0, max);
}

// Torneo, club y categorías del torneo. Devuelve null si algo no existe.
async function cargarContexto(db, clubId, torneoId) {
  if (!clubId || !torneoId) return null;
  const [snapTorneo, snapClub, snapCats] = await Promise.all([
    db.collection("torneos_carnet").doc(torneoId).get(),
    db.collection("clubes_carnet").where("uid", "==", clubId).limit(1).get(),
    db.collection("categorias_carnet").get(),
  ]);
  if (!snapTorneo.exists || snapClub.empty) return null;
  const torneo = snapTorneo.data();
  const club = snapClub.docs[0].data();
  const ids = (torneo.categorias || []).map(c => (typeof c === "string" ? c : c.id));
  const categorias = snapCats.docs
    .map(d => ({ id: d.id, nombre: d.data().nombre, tipo: d.data().tipo || "jugador" }))
    .filter(c => ids.includes(c.id));
  const abierta = torneo.estado === "activo" || club.inscripcionEspecial === true;
  return { torneo, club, categorias, abierta };
}

function tipoDe(categorias, nombre) {
  return categorias.find(c => c.nombre === nombre)?.tipo || "jugador";
}

function maxDeCategoria(torneo, categorias, nombre) {
  const id = categorias.find(c => c.nombre === nombre)?.id;
  const item = (torneo.categorias || []).find(c => typeof c === "object" && c.id === id);
  return parseInt(item?.maxJugadores) || 0;
}

function permitePases(torneo, categorias, nombre) {
  if (torneo.noPermitirPases !== true) return true;
  const id = categorias.find(c => c.nombre === nombre)?.id;
  const item = (torneo.categorias || []).find(c => typeof c === "object" && c.id === id);
  return item?.permitePases === true;
}

// Categorías con el cupo completo para este club
async function categoriasLlenas(db, ctx, clubId, torneoId, excluirId) {
  const conMax = ctx.categorias
    .map(c => ({ nombre: c.nombre, max: maxDeCategoria(ctx.torneo, ctx.categorias, c.nombre) }))
    .filter(c => c.max > 0);
  if (conMax.length === 0) return [];
  const snap = await db.collection("jugadores_carnet").where("clubId", "==", clubId).where("torneoId", "==", torneoId).get();
  const ocupados = {};
  snap.docs.forEach(d => {
    if (d.id === excluirId) return;
    const j = d.data();
    if (["rechazado", "inactivo"].includes(j.estado)) return;
    ocupados[j.categoria] = (ocupados[j.categoria] || 0) + 1;
  });
  return conMax.filter(c => (ocupados[c.nombre] || 0) >= c.max).map(c => c.nombre);
}

// Controles: otro club / pases, cupo y "ya inscripto en este club".
// Devuelve { error } o { existentes } (registros del mismo DNI en este club y torneo).
async function revisar(db, ctx, { dni, clubId, torneoId, categoria, excluirId, msjYaInscripto }) {
  const tipoNuevo = tipoDe(ctx.categorias, categoria);
  const snapDni = await db.collection("jugadores_carnet").where("dni", "==", dni).where("torneoId", "==", torneoId).get();
  const registros = snapDni.docs.filter(d => d.id !== excluirId).map(d => ({ id: d.id, ...d.data() }));

  const errores = [];

  // Otro club (solo categorías de jugadores, y si el torneo no permite varios clubes)
  if (ctx.torneo.permitirVariosClubes !== true && tipoNuevo === "jugador") {
    const enOtros = registros
      .filter(j => j.clubId !== clubId && j.estado !== "rechazado")
      .filter(j => tipoDe(ctx.categorias, j.categoria) === "jugador");
    if (enOtros.some(j => j.estado !== "inactivo")) errores.push(MSJ_OTRO_CLUB);
    else if (enOtros.length > 0 && !permitePases(ctx.torneo, ctx.categorias, categoria)) errores.push(MSJ_SIN_PASES);
  }

  // Cupo de la categoría
  const max = maxDeCategoria(ctx.torneo, ctx.categorias, categoria);
  if (max > 0) {
    const snapClub = await db.collection("jugadores_carnet").where("clubId", "==", clubId).where("torneoId", "==", torneoId).get();
    const ocupados = snapClub.docs.filter(d => {
      if (d.id === excluirId) return false;
      const j = d.data();
      return j.categoria === categoria && !["rechazado", "inactivo"].includes(j.estado);
    }).length;
    if (ocupados >= max) errores.push(`El cupo de la categoría ${categoria} ya está completo (máximo ${max})`);
  }

  if (errores.length > 0) return { error: errores.join(". ") };

  // Ya inscripto en este club
  const existentes = registros.filter(j => j.clubId === clubId);
  const conflicto = tipoNuevo === "jugador" && existentes.some(j =>
    !["rechazado", "inactivo"].includes(j.estado) && tipoDe(ctx.categorias, j.categoria) === "jugador");
  if (conflicto) return { error: msjYaInscripto };

  return { existentes };
}

function datosPublicos(ctx) {
  return {
    torneo: { nombre: ctx.torneo.nombre || "", permitirGaleria: ctx.torneo.permitirGaleria === true, categorias: ctx.torneo.categorias || [] },
    club: { nombre: ctx.club.nombre || "", logoUrl: ctx.club.logoUrl || "", permitirGaleria: ctx.club.permitirGaleria === true },
    categorias: ctx.categorias,
  };
}

// Lo que necesita el formulario para mostrarse.
// data: { tipo: "inscripcion", clubId, torneoId } | { tipo: "reinscripcion", jugadorId }
exports.formularioPublico = onCall(async (request) => {
  const db = getFirestore();
  const { tipo } = request.data || {};

  if (tipo === "inscripcion") {
    const clubId = texto(request.data.clubId, 128);
    const torneoId = texto(request.data.torneoId, 128);
    const ctx = await cargarContexto(db, clubId, torneoId);
    if (!ctx || !ctx.abierta) return { abierta: false };
    return { abierta: true, ...datosPublicos(ctx), categoriasLlenas: await categoriasLlenas(db, ctx, clubId, torneoId) };
  }

  if (tipo === "reinscripcion") {
    const jugadorId = texto(request.data.jugadorId, 128);
    if (!jugadorId) return { estadoLink: "invalido" };
    const snap = await db.collection("jugadores_carnet").doc(jugadorId).get();
    if (!snap.exists) return { estadoLink: "invalido" };
    const j = snap.data();
    if (j.estado !== "rechazado") {
      return { estadoLink: ["pendiente", "habilitado"].includes(j.estado) ? j.estado : "invalido" };
    }
    const ctx = await cargarContexto(db, j.clubId, j.torneoId);
    if (!ctx) return { estadoLink: "invalido" };
    if (!ctx.abierta) return { estadoLink: "ok", abierta: false, club: { nombre: ctx.club.nombre || "" } };
    return {
      estadoLink: "ok",
      abierta: true,
      ...datosPublicos(ctx),
      categoriasLlenas: await categoriasLlenas(db, ctx, j.clubId, j.torneoId, jugadorId),
      jugador: {
        apellido: j.apellido || "", nombre: j.nombre || "", dni: j.dni || "",
        fechaNacimiento: j.fechaNacimiento || "", categoria: j.categoria || "", motivoRechazo: j.motivoRechazo || "",
      },
    };
  }

  throw new HttpsError("invalid-argument", "Datos inválidos");
});

// Revisa y, si no es solo revisión, guarda la inscripción o la reinscripción.
// data: { tipo, clubId, torneoId | jugadorId, datos: { apellido, nombre, dni, fechaNacimiento, categoria },
//         soloRevisar, fotos: { carnet, dniFrente, dniDorso }, nombresArchivos }
// Devuelve { ok: true, viejo? } o { ok: false, error }.
// "viejo" son las fotos del registro reemplazado, para mandarlas a la papelera de Drive.
exports.enviarInscripcionPublica = onCall(async (request) => {
  const db = getFirestore();
  const d = request.data || {};
  const tipo = d.tipo;
  const datos = d.datos || {};
  const apellido = texto(datos.apellido).toUpperCase();
  const nombre = texto(datos.nombre).toUpperCase();
  const dni = String(datos.dni ?? "").replace(/\D/g, "").slice(0, 10);
  const fechaNacimiento = texto(datos.fechaNacimiento, 10);
  const categoria = texto(datos.categoria);
  if (!apellido || !nombre || !dni || !/^\d{4}-\d{2}-\d{2}$/.test(fechaNacimiento) || !categoria) {
    return { ok: false, error: "Completá todos los campos" };
  }

  // Club, torneo y (en la reinscripción) el registro rechazado
  let clubId, torneoId, jugadorRechazado = null;
  if (tipo === "inscripcion") {
    clubId = texto(d.clubId, 128);
    torneoId = texto(d.torneoId, 128);
  } else if (tipo === "reinscripcion") {
    const jugadorId = texto(d.jugadorId, 128);
    const snap = jugadorId ? await db.collection("jugadores_carnet").doc(jugadorId).get() : null;
    if (!snap?.exists || snap.data().estado !== "rechazado") return { ok: false, error: "Este link no es válido o ya fue utilizado" };
    jugadorRechazado = { id: snap.id, ...snap.data() };
    clubId = jugadorRechazado.clubId;
    torneoId = jugadorRechazado.torneoId;
  } else {
    throw new HttpsError("invalid-argument", "Datos inválidos");
  }

  const ctx = await cargarContexto(db, clubId, torneoId);
  if (!ctx || !ctx.abierta) return { ok: false, error: "La inscripción está cerrada" };
  if (!ctx.categorias.some(c => c.nombre === categoria)) return { ok: false, error: "La categoría no es válida para este torneo" };

  const revision = await revisar(db, ctx, {
    dni, clubId, torneoId, categoria,
    excluirId: jugadorRechazado?.id,
    msjYaInscripto: tipo === "inscripcion" ? "Ya estás inscripto en este club" : "Ya hay un jugador con ese DNI inscripto en este club",
  });
  if (revision.error) return { ok: false, error: revision.error };
  if (d.soloRevisar) return { ok: true };

  // Fotos: tienen que ser las tres, y de Google Drive (las sube el formulario antes de llamar acá)
  const fotos = d.fotos || {};
  const esDrive = u => typeof u === "string" && /^https:\/\/drive\.google\.com\//.test(u) && u.length < 300;
  if (!esDrive(fotos.carnet) || !esDrive(fotos.dniFrente) || !esDrive(fotos.dniDorso)) {
    return { ok: false, error: "Faltan las fotos" };
  }
  const na = d.nombresArchivos || {};
  const nombresArchivos = { carnet: texto(na.carnet, 150), dniFrente: texto(na.dniFrente, 150), dniDorso: texto(na.dniDorso, 150) };

  const datosJugador = {
    apellido, nombre, dni, fechaNacimiento, categoria,
    clubId, torneoId,
    estado: "pendiente",
    motivoRechazo: "",
    fotoCarnetUrl: fotos.carnet,
    fotoDniFrente: fotos.dniFrente,
    fotoDniDorso: fotos.dniDorso,
    nombresArchivos,
  };

  // Registro a reemplazar: en la reinscripción, el rechazado del link; en la inscripción,
  // uno rechazado o inactivo de la misma categoría en este club (igual que antes).
  let viejo = jugadorRechazado;
  if (!viejo) {
    viejo = revision.existentes.find(j => j.categoria === categoria && ["rechazado", "inactivo"].includes(j.estado)) || null;
  }

  if (viejo) {
    await db.collection("jugadores_carnet").doc(viejo.id).update({
      ...datosJugador,
      // Igual que antes: la reinscripción por link marca la fecha de actualización;
      // la inscripción que reemplaza un registro viejo cuenta como nueva
      ...(tipo === "reinscripcion" ? { actualizadoEn: new Date() } : { creadoEn: new Date() }),
      // Las fotos nuevas quedan en la carpeta del torneo actual
      carpetaDrive: FieldValue.delete(),
    });
    return {
      ok: true,
      viejo: {
        fotoCarnetUrl: viejo.fotoCarnetUrl || "", fotoDniFrente: viejo.fotoDniFrente || "", fotoDniDorso: viejo.fotoDniDorso || "",
        carpetaDrive: viejo.carpetaDrive || null,
      },
    };
  }

  await db.collection("jugadores_carnet").add({ ...datosJugador, creadoEn: new Date() });
  return { ok: true };
});
