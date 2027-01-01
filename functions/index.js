const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { defineSecret } = require("firebase-functions/params");
const { onDocumentWrittenWithAuthContext } = require("firebase-functions/v2/firestore");

initializeApp();

// Clave que comparte esta función con el script de Drive (Apps Script): el script solo
// borra, renombra o entrega imágenes si la pide alguien que conoce la clave.
const CLAVE_DRIVE = defineSecret("CLAVE_DRIVE");

exports.cambiarPasswordUsuario = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Debes estar autenticado");
  }

  // usuarioActual acepta el rol guardado como "rol" o "Rol", igual que el resto de la app
  const usuario = await usuarioActual(getFirestore(), request);
  if (usuario?.rol !== "admin") {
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

// Años de nacimiento permitidos en una categoría del torneo (item = { anioNacDesde, anioNacHasta }).
// Devuelve null si no tiene años cargados. Si tiene uno solo, el otro extremo queda abierto.
function rangoDeAnios(item) {
  const desde = parseInt(item?.anioNacDesde) || null, hasta = parseInt(item?.anioNacHasta) || null;
  if (!desde && !hasta) return null;
  return desde && hasta && desde > hasta ? { desde: hasta, hasta: desde } : { desde, hasta };
}

function fueraDeRango(rango, fechaNacimiento) {
  const anio = parseInt(String(fechaNacimiento || "").slice(0, 4));
  if (!rango || !anio) return false;
  return (rango.desde !== null && anio < rango.desde) || (rango.hasta !== null && anio > rango.hasta);
}

// Año de nacimiento, si el torneo tiene prendida la opción "controlarAnios" (igual que src/utils/inscripcion.js).
// Vale para todas las categorías (también técnicos y delegados) que tengan años cargados.
function errorDeAnio(torneo, categorias, categoria, fechaNacimiento) {
  if (torneo.controlarAnios !== true) return null;
  const id = categorias.find(c => c.nombre === categoria)?.id;
  const rango = rangoDeAnios((torneo.categorias || []).find(c => typeof c === "object" && c.id === id));
  if (!fueraDeRango(rango, fechaNacimiento)) return null;
  const { desde, hasta } = rango;
  const permitidos = !hasta ? `desde ${desde}` : !desde ? `hasta ${hasta}` : desde === hasta ? `en ${desde}` : `entre ${desde} y ${hasta}`;
  return `Nació en ${String(fechaNacimiento).slice(0, 4)} y la categoría ${categoria} es para nacidos ${permitidos}`;
}

// ---------- Inscripción de mitad de año (igual que src/utils/inscripcion.js) ----------
// El torneo tiene la fecha desde la que cuentan (fechaIncorporaciones), cuántas puede hacer cada
// club por categoría (maxIncorporaciones; una categoría puede tener el suyo) y los lugares extra
// que da el admin (incorporacionesExtra[clubId][categoriaId]). Sin fecha, no se controla nada.

// Momento desde el que cuentan (hora de Argentina), o null si el torneo no tiene fecha
function inicioIncorporaciones(torneo) {
  const fecha = torneo?.fechaIncorporaciones;
  return /^\d{4}-\d{2}-\d{2}$/.test(fecha || "") ? new Date(`${fecha}T00:00:00-03:00`) : null;
}

function mitadDeAnioActiva(torneo) {
  const inicio = inicioIncorporaciones(torneo);
  return inicio !== null && Date.now() >= inicio.getTime();
}

const enMs = f => (f?.toDate ? f.toDate() : new Date(f || 0)).getTime();

// ¿Esta ficha ocupa una incorporación? Los rechazados no; las bajas sí, porque no la devuelven.
// El que vuelve la ocupa desde que pide la reactivación (al aprobarla se anota incorporadoEn).
function esIncorporacion(j, torneo) {
  const inicio = inicioIncorporaciones(torneo);
  if (!inicio || j.estado === "rechazado") return false;
  if (j.estado === "reactivacion_solicitada" && mitadDeAnioActiva(torneo)) return true;
  return Math.max(enMs(j.creadoEn), enMs(j.incorporadoEn)) >= inicio.getTime();
}

// Cuántas puede hacer el club en la categoría, o null si no tiene límite.
// El número general vale solo para jugadores; técnicos y delegados, si se les pone uno propio.
function maxIncorporaciones(torneo, categoria, clubId) {
  const item = (torneo?.categorias || []).find(c => typeof c === "object" && c.id === categoria?.id);
  const propio = parseInt(item?.maxIncorporaciones);
  const max = propio >= 0 ? propio : (categoria?.tipo || "jugador") === "jugador" ? parseInt(torneo?.maxIncorporaciones) : NaN;
  if (!(max >= 0)) return null;
  return max + (parseInt(torneo?.incorporacionesExtra?.[clubId]?.[categoria.id]) || 0);
}

// Uso por categoría: [{ id, nombre, max, usadas }], solo de las que tienen límite.
// jugadores: fichas del club en el torneo. No cuenta la ficha excluirId ni las del mismo DNI
// (si el jugador ya ocupaba un lugar, sigue siendo el mismo).
function usoIncorporaciones({ torneo, categorias, clubId, jugadores, excluirId, dni }) {
  if (!mitadDeAnioActiva(torneo)) return [];
  const cuentan = jugadores.filter(j => (!excluirId || j.id !== excluirId) && (!dni || j.dni !== dni) && esIncorporacion(j, torneo));
  return categorias
    .map(c => ({ id: c.id, nombre: c.nombre, max: maxIncorporaciones(torneo, c, clubId), usadas: cuentan.filter(j => j.categoria === c.nombre).length }))
    .filter(c => c.max !== null);
}

async function jugadoresDelClub(db, clubId, torneoId) {
  const snap = await db.collection("jugadores_carnet").where("clubId", "==", clubId).where("torneoId", "==", torneoId).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// Categorías en las que el club ya usó todas las incorporaciones (el formulario las marca)
async function sinIncorporaciones(db, ctx, clubId, torneoId, excluirId) {
  if (!mitadDeAnioActiva(ctx.torneo)) return [];
  const jugadores = await jugadoresDelClub(db, clubId, torneoId);
  return usoIncorporaciones({ torneo: ctx.torneo, categorias: ctx.categorias, clubId, jugadores, excluirId })
    .filter(c => c.usadas >= c.max).map(c => c.nombre);
}

function mensajeIncorporaciones({ nombre, max }) {
  if (max === 0) return `La categoría ${nombre} no permite incorporaciones a mitad de año`;
  const cuantas = max === 1 ? "la única incorporación" : `las ${max} incorporaciones`;
  return `El club ya usó ${cuantas} de la categoría ${nombre}`;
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

// Otro club: solo categorías de jugadores, y si el torneo no permite varios clubes.
// registros: fichas del mismo DNI en el torneo. Devuelve null si puede, o el mensaje de error.
function errorDeOtroClub(ctx, registros, clubId, categoria) {
  if (ctx.torneo.permitirVariosClubes === true || tipoDe(ctx.categorias, categoria) !== "jugador") return null;
  const enOtros = registros
    .filter(j => j.clubId !== clubId && j.estado !== "rechazado")
    .filter(j => tipoDe(ctx.categorias, j.categoria) === "jugador");
  if (enOtros.some(j => j.estado !== "inactivo")) return MSJ_OTRO_CLUB;
  if (enOtros.length > 0 && !permitePases(ctx.torneo, ctx.categorias, categoria)) return MSJ_SIN_PASES;
  return null;
}

// Controles: año de nacimiento, otro club / pases, cupo y "ya inscripto en este club".
// Devuelve { error } o { existentes } (registros del mismo DNI en este club y torneo).
async function revisar(db, ctx, { dni, clubId, torneoId, categoria, fechaNacimiento, excluirId, msjYaInscripto }) {
  const tipoNuevo = tipoDe(ctx.categorias, categoria);
  const snapDni = await db.collection("jugadores_carnet").where("dni", "==", dni).where("torneoId", "==", torneoId).get();
  const registros = snapDni.docs.filter(d => d.id !== excluirId).map(d => ({ id: d.id, ...d.data() }));

  const errores = [];

  // Año de nacimiento de la categoría
  const errorAnio = errorDeAnio(ctx.torneo, ctx.categorias, categoria, fechaNacimiento);
  if (errorAnio) errores.push(errorAnio);

  const errorOtroClub = errorDeOtroClub(ctx, registros, clubId, categoria);
  if (errorOtroClub) errores.push(errorOtroClub);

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

  // Incorporaciones de mitad de año
  if (mitadDeAnioActiva(ctx.torneo)) {
    const cat = ctx.categorias.filter(c => c.nombre === categoria);
    const jugadores = await jugadoresDelClub(db, clubId, torneoId);
    const [uso] = usoIncorporaciones({ torneo: ctx.torneo, categorias: cat, clubId, jugadores, excluirId, dni });
    if (uso && uso.usadas >= uso.max) errores.push(mensajeIncorporaciones(uso));
  }

  if (errores.length > 0) return { error: errores.join("\n") };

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
    return { abierta: true, ...datosPublicos(ctx), categoriasLlenas: await categoriasLlenas(db, ctx, clubId, torneoId), sinIncorporaciones: await sinIncorporaciones(db, ctx, clubId, torneoId) };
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
      sinIncorporaciones: await sinIncorporaciones(db, ctx, j.clubId, j.torneoId, jugadorId),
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
    dni, clubId, torneoId, categoria, fechaNacimiento,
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
      // Un rechazado de la primera etapa que se reinscribe a mitad de año es una incorporación
      ...(tipo === "reinscripcion" && mitadDeAnioActiva(ctx.torneo) ? { incorporadoEn: new Date() } : {}),
      // Las fotos nuevas quedan en la carpeta del torneo actual
      carpetaDrive: FieldValue.delete(),
      // Lo presentó el club con su link: deja de figurar como fichado por la liga
      fichadoPorLiga: FieldValue.delete(),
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

// =====================================================================
// Consultas que necesitan mirar fichas de otros clubes. Las reglas de la base solo dejan
// leer a cada usuario lo suyo, así que las hace el servidor y devuelve lo justo.
// =====================================================================

// ¿El DNI está inscripto en otro club del torneo? Devuelve { error }: el mensaje o null.
// data: { dni, clubId, torneoId, categoria }. No dice en qué club ni muestra datos.
exports.controlarOtroClub = onCall(async (request) => {
  const db = getFirestore();
  const usuario = await usuarioActual(db, request);
  const d = request.data || {};
  const dni = String(d.dni ?? "").replace(/\D/g, "").slice(0, 10);
  const clubId = texto(d.clubId, 128);
  const torneoId = texto(d.torneoId, 128);
  if (!dni) throw new HttpsError("invalid-argument", "Datos inválidos");
  const ctx = usuario && await cargarContexto(db, clubId, torneoId);
  const puede = usuario?.rol === "admin"
    || (usuario?.rol === "club" && !!clubId && usuario.clubId === clubId && ctx?.club.torneoId === torneoId)
    || (usuario?.rol === "liga" && (usuario.torneoIds || []).includes(torneoId));
  if (!puede) throw new HttpsError("permission-denied", "No tenés permiso para revisar este jugador");
  if (!ctx) throw new HttpsError("not-found", "No existe el club o el torneo");
  const snap = await db.collection("jugadores_carnet").where("dni", "==", dni).where("torneoId", "==", torneoId).get();
  return { error: errorDeOtroClub(ctx, snap.docs.map(x => x.data()), clubId, texto(d.categoria)) };
});

// Lo que muestra la pantalla de verificación al escanear el QR de un carnet (cualquier usuario activo).
// El QR lleva el número del carnet, que es el de la primera ficha del jugador: con "Nueva edición"
// se crea una ficha nueva que guarda ese número en carnetId, y la primera queda en el torneo
// archivado. De todas las fichas de ese carnet se usa la más nueva de un torneo no archivado.
// Devuelve { existe, archivado, jugador, club, torneo }; sin datos si no existe o está archivado.
exports.verificarCarnet = onCall(async (request) => {
  const db = getFirestore();
  if (!(await usuarioActual(db, request))) throw new HttpsError("permission-denied", "Tenés que iniciar sesión");
  const numero = texto(request.data?.numero, 128);
  if (!numero || numero.includes("/")) return { existe: false };

  const [propia, siguientes] = await Promise.all([
    db.collection("jugadores_carnet").doc(numero).get(),
    db.collection("jugadores_carnet").where("carnetId", "==", numero).get(),
  ]);
  const fichas = new Map();
  [propia, ...siguientes.docs].filter(x => x.exists).forEach(x => fichas.set(x.id, x.data()));
  if (fichas.size === 0) return { existe: false };

  const lista = await Promise.all([...fichas.values()].map(async jugador => {
    const snap = jugador.torneoId ? await db.collection("torneos_carnet").doc(jugador.torneoId).get() : null;
    return { jugador, torneo: snap?.exists ? snap.data() : null };
  }));
  const fecha = x => x.jugador.creadoEn?.toMillis?.() || 0;
  lista.sort((a, b) => fecha(b) - fecha(a));
  const vigente = lista.find(x => x.torneo?.estado !== "archivado");
  if (!vigente) return { existe: true, archivado: true };

  const { jugador: j, torneo } = vigente;
  const snapClub = j.clubId ? await db.collection("clubes_carnet").where("uid", "==", j.clubId).limit(1).get() : null;
  const club = snapClub && !snapClub.empty ? snapClub.docs[0].data() : null;
  const campos = ["apellido", "nombre", "dni", "fechaNacimiento", "categoria", "estado", "fotoCarnetUrl", "carnetVenceAnio"];
  return {
    existe: true,
    archivado: false,
    jugador: Object.fromEntries(campos.map(c => [c, j[c] ?? ""])),
    club: club && { nombre: club.nombre || "", logoUrl: club.logoUrl || "" },
    torneo: torneo && { nombre: torneo.nombre || "", carnetVenceAnio: torneo.carnetVenceAnio || "" },
  };
});

// =====================================================================
// Operaciones de Drive. El script de Drive (Apps Script) solo borra, renombra
// o entrega imágenes si se lo pide esta función con la clave secreta.
// Esta función decide quién puede hacer qué:
//   - admin: todo.
//   - visualizador con permiso de ver DNI: ver las fotos del DNI de su torneo.
//   - cualquiera (club, formularios públicos sin sesión): mandar a la papelera
//     solo fotos que ya no usa ningún jugador ni ningún club (pendientes borrados,
//     fotos reemplazadas, subidas que fallaron).
// =====================================================================

function idDeUrlDrive(url) {
  if (!url || typeof url !== "string") return "";
  return url.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] || url.match(/[?&]id=([a-zA-Z0-9_-]+)/)?.[1] || "";
}

async function llamarScript(datos) {
  const url = process.env.APPS_SCRIPT_URL;
  if (!url) throw new HttpsError("failed-precondition", "Falta la dirección del script de Drive");
  const resp = await fetch(url, { method: "POST", body: JSON.stringify({ ...datos, clave: CLAVE_DRIVE.value() }) });
  const texto = await resp.text();
  try { return JSON.parse(texto); } catch { throw new HttpsError("internal", "El script de Drive no respondió bien"); }
}

// Registro del usuario con sesión (Usuarios/{uid}), o null
async function usuarioActual(db, request) {
  if (!request.auth) return null;
  const snap = await db.collection("Usuarios").doc(request.auth.uid).get();
  if (!snap.exists) return null;
  const u = snap.data();
  if (u.activo === false) return null;
  return { ...u, rol: String(u.rol || u.Rol || "").toLowerCase() };
}

// ¿Algún jugador o club usa este link?
async function linkEnUso(db, url) {
  const consultas = [
    db.collection("jugadores_carnet").where("fotoCarnetUrl", "==", url).limit(1).get(),
    db.collection("jugadores_carnet").where("fotoDniFrente", "==", url).limit(1).get(),
    db.collection("jugadores_carnet").where("fotoDniDorso", "==", url).limit(1).get(),
    db.collection("clubes_carnet").where("logoUrl", "==", url).limit(1).get(),
  ];
  return (await Promise.all(consultas)).some(s => !s.empty);
}

exports.operacionDrive = onCall({ secrets: [CLAVE_DRIVE] }, async (request) => {
  const db = getFirestore();
  const d = request.data || {};
  const usuario = await usuarioActual(db, request);
  const esAdmin = usuario?.rol === "admin";

  // Mandar a la papelera. Recibe los links (no los IDs) para poder revisar si alguien los usa.
  if (d.accion === "eliminar") {
    const urls = (Array.isArray(d.urls) ? d.urls : []).filter(u => typeof u === "string" && u.length < 300).slice(0, 20);
    const permitidos = [];
    const rechazados = [];
    for (const url of urls) {
      const id = idDeUrlDrive(url);
      if (!id) continue;
      if (esAdmin || !(await linkEnUso(db, url))) permitidos.push(id);
      else rechazados.push(id);
    }
    const r = permitidos.length ? await llamarScript({ action: "eliminar", fileIds: permitidos }) : { ok: true, eliminados: [] };
    return { ...r, rechazados };
  }

  // Ver una foto del DNI de un jugador (las fotos del DNI no tienen link público)
  if (d.accion === "verFotoJugador") {
    if (!usuario) throw new HttpsError("unauthenticated", "Tenés que iniciar sesión");
    const campo = ["fotoDniFrente", "fotoDniDorso", "fotoCarnetUrl"].includes(d.campo) ? d.campo : null;
    if (!campo || !d.jugadorId) throw new HttpsError("invalid-argument", "Datos inválidos");
    const snap = await db.collection("jugadores_carnet").doc(String(d.jugadorId)).get();
    if (!snap.exists) throw new HttpsError("not-found", "No existe el jugador");
    const j = snap.data();
    const puede = esAdmin || (
      // Igual que el panel del visualizador: verDni vale salvo que sea false,
      // y una lista de estados vacía significa "todos los estados"
      usuario.rol === "visualizador" && usuario.verDni !== false && j.torneoId === usuario.torneoId &&
      (!Array.isArray(usuario.estadosVisibles) || usuario.estadosVisibles.length === 0 || usuario.estadosVisibles.includes(j.estado))
    );
    if (!puede) throw new HttpsError("permission-denied", "No tenés permiso para ver esta foto");
    const id = idDeUrlDrive(j[campo]);
    if (!id) return { ok: false, error: "El jugador no tiene esa foto" };
    const r = await llamarScript({ action: "obtenerImagenBase64", fileId: id });
    if (r.error) return { ok: false, error: r.error };
    return { ok: true, base64: r.base64, mimeType: r.mimeType };
  }

  // El resto es solo para el admin
  if (!esAdmin) throw new HttpsError("permission-denied", "Solo el administrador puede hacer esto");

  if (d.accion === "imagenPorId") {
    const r = await llamarScript({ action: "obtenerImagenBase64", fileId: String(d.fileId || "") });
    return r.error ? { ok: false, error: r.error } : { ok: true, base64: r.base64, mimeType: r.mimeType };
  }
  if (d.accion === "renombrarPorId") {
    return llamarScript({ action: "renombrarPorId", fileId: String(d.fileId || ""), nombreNuevo: String(d.nombreNuevo || "") });
  }
  if (d.accion === "renombrarCarpeta") {
    return llamarScript({
      action: "renombrarCarpeta",
      torneoNombre: String(d.torneoNombre || ""),
      nombreActual: String(d.nombreActual || ""),
      nombreNuevo: String(d.nombreNuevo || ""),
    });
  }
  throw new HttpsError("invalid-argument", "Acción desconocida");
});

// =====================================================================
// Historial de los jugadores. Cada vez que cambia una ficha de jugadores_carnet
// (venga de un club, del admin o de un link público), esta función anota qué
// cambió y quién lo hizo en historial_carnet. Solo el admin lo puede leer
// (firestore.rules) y nadie lo puede escribir desde la app.
// Cada entrada guarda los DNI involucrados ("dnis") para ver toda la historia de
// una persona, en todos los clubes y ediciones, aunque se borre la ficha.
// =====================================================================

const { describirCambio } = require("./historial");

async function nombreDelClub(db, clubId) {
  if (!clubId) return "";
  const c = await db.collection("clubes_carnet").where("uid", "==", clubId).limit(1).get();
  return c.empty ? "" : c.docs[0].data().nombre;
}

// Usuario Liga que hizo este cambio, o null. Lo que escribe la liga lleva una firma con la hora
// (ligaMarca, controlada por firestore.rules): vale solo si la puso este mismo cambio.
function firmaDeLiga(a, b, horaEvento) {
  const m = b?.ligaMarca;
  const ms = f => f?.toMillis?.() || 0;
  if (!m?.uid || ms(m.en) === ms(a?.ligaMarca?.en)) return null;
  return Math.abs(new Date(horaEvento).getTime() - ms(m.en)) < 5 * 60 * 1000 ? m.uid : null;
}

// Quién hizo el cambio, según lo que informa Firebase
async function quienHizoElCambio(db, event) {
  const antes = event.data?.before?.exists ? event.data.before.data() : null;
  const despues = event.data?.after?.exists ? event.data.after.data() : null;
  const uidLiga = firmaDeLiga(antes, despues, event.time);
  if (uidLiga) {
    const [snap, club] = await Promise.all([db.collection("Usuarios").doc(uidLiga).get(), nombreDelClub(db, despues.clubId)]);
    const usuario = snap.data()?.usuario;
    return { tipo: "liga", texto: `Liga${usuario ? ` (${usuario})` : ""}${club ? ` para ${club}` : ""}`, uid: uidLiga };
  }
  const authId = event.authId || "";
  if (authId && !authId.includes("@")) {
    const snap = await db.collection("Usuarios").doc(authId).get();
    if (snap.exists) {
      const u = snap.data();
      const rol = String(u.rol || u.Rol || "").toLowerCase();
      if (rol === "admin") return { tipo: "admin", texto: "Admin", uid: authId };
      if (rol === "club") {
        const c = await db.collection("clubes_carnet").where("uid", "==", authId).limit(1).get();
        return { tipo: "club", texto: c.empty ? "Club" : `Club ${c.docs[0].data().nombre}`, uid: authId };
      }
      return { tipo: rol || "usuario", texto: rol || "Usuario", uid: authId };
    }
    return { tipo: "usuario", texto: "Usuario sin registro", uid: authId };
  }
  // Las fichas solo se escriben desde el servidor en el formulario público
  if (event.authType === "service_account") return { tipo: "publico", texto: "Link público", uid: "" };
  // Si Firebase no informa el usuario, se deduce por el tipo de cambio: las reglas de
  // seguridad solo le permiten al club estos movimientos; todo lo demás es del admin.
  const a = event.data?.before?.exists ? event.data.before.data() : null;
  const b = event.data?.after?.exists ? event.data.after.data() : null;
  const de = a?.estado, a2 = b?.estado;
  const deClub = (!a && a2 === "pendiente") || (a && !b && de === "pendiente") ||
    (a && b && ((["rechazado", "inactivo"].includes(de) && a2 === "pendiente") ||
      (de === "habilitado" && a2 === "baja_solicitada") || (de === "baja_solicitada" && a2 === "habilitado") ||
      (de === "inactivo" && a2 === "reactivacion_solicitada") || (de === "reactivacion_solicitada" && a2 === "inactivo")));
  if (deClub) {
    const clubId = (b || a).clubId;
    const c = clubId ? await db.collection("clubes_carnet").where("uid", "==", clubId).limit(1).get() : null;
    return { tipo: "club", texto: c && !c.empty ? `Club ${c.docs[0].data().nombre}` : "Club", uid: "", deducido: true };
  }
  return { tipo: "admin", texto: "Admin", uid: "", deducido: true };
}

exports.registrarHistorialJugador = onDocumentWrittenWithAuthContext("jugadores_carnet/{jugadorId}", async (event) => {
  const a = event.data?.before?.exists ? event.data.before.data() : null;
  const b = event.data?.after?.exists ? event.data.after.data() : null;
  const cambio = describirCambio(a, b);
  if (!cambio) return;
  const db = getFirestore();
  const actual = b || a;
  const dnis = [...new Set([a?.dni, b?.dni].filter(Boolean).map(String))];
  await db.collection("historial_carnet").add({
    jugadorId: event.params.jugadorId,
    dnis,
    apellido: actual.apellido || "",
    nombre: actual.nombre || "",
    torneoId: actual.torneoId || "",
    clubId: actual.clubId || "",
    tipo: cambio.tipo,
    detalle: cambio.detalle,
    quien: await quienHizoElCambio(db, event),
    fecha: FieldValue.serverTimestamp(),
  });
});


// App de ligas: resumen de partidos por categoría (ver ligas.js)
exports.actualizarResumenPartidos = require("./ligas").actualizarResumenPartidos;
exports.usuariosLiga = require("./usuariosLigas").usuariosLiga;
exports.registrarCambioLigas = require("./registroLigas").registrarCambioLigas;
exports.borrarLigas = require("./borrarLigas").borrarLigas;
exports.copiarInterzonal = require("./interzonal").copiarInterzonal;
exports.registrarPrivadoLigas = require("./registroLigas").registrarPrivadoLigas;
exports.sincronizarJugadorLigas = require("./jugadoresLigas").sincronizarJugadorLigas;
exports.identificarJugadorLigas = require("./jugadoresLigas").identificarJugadorLigas;
exports.jugadoresLigas = require("./jugadoresLigas").jugadoresLigas;
