// Usuarios del panel de la app de ligas (liga-torneos) y sus permisos por liga.
//
// Cada usuario tiene una cuenta de inicio de sesión (con un email inventado a partir de su
// nombre de usuario, como los clubes de App-Carnet) y un registro en ligas_usuarios/{uid}:
//
//   { usuario, nombre, email, permisos: { [ligaId]: ["resultados", ...] }, ligas: [ligaId...],
//     competencias: { [ligaId]: [idCompetencia...] },   // sin la liga o vacío = todas
//     creadoEn, creadoPor, modificadoEn, modificadoPor }
//
// Van en una lista aparte de "Usuarios" (App-Carnet) a propósito: los usuarios de App-Carnet
// pueden leer los jugadores con DNI, y los de ligas no tienen por qué.
//
// Solo esta función escribe en ligas_usuarios (las reglas no dejan escribir desde la app).
// La usa el admin general (rol admin en Usuarios) para todas las ligas, y quien tiene el
// permiso "usuarios" en una liga, solo para esa liga.

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const PERMISOS = ["resultados", "goleadores", "tarjetas", "jugadores", "armado", "usuarios"];
const DOMINIO_EMAIL = "ligas-torneos.com";

// "Juan Pérez 2" -> "juanperez2" (igual que el ingreso con usuario de App-Carnet)
function normalizarUsuario(texto) {
  return String(texto || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}

function emailDe(usuario) {
  return `${normalizarUsuario(usuario)}@${DOMINIO_EMAIL}`;
}

function limpiarPermisos(lista) {
  if (!Array.isArray(lista)) return [];
  return PERMISOS.filter((p) => lista.includes(p));
}

function limpiarCompetencias(lista) {
  if (!Array.isArray(lista)) return [];
  return [...new Set(lista.filter((c) => typeof c === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(c)))].slice(0, 200);
}

// Competencias a las que está limitado en una liga ([] = todas)
function alcanceDe(datos, ligaId) {
  return (datos.competencias || {})[ligaId] || [];
}

async function esAdminGeneral(db, uid) {
  const snap = await db.doc(`Usuarios/${uid}`).get();
  if (!snap.exists) return false;
  const d = snap.data();
  return d.rol === "admin" || d.Rol === "admin";
}

// Quién llama: { uid, admin, permisos } (permisos de ligas_usuarios, {} si no tiene)
async function quienLlama(db, request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Tenés que iniciar sesión");
  const uid = request.auth.uid;
  if (await esAdminGeneral(db, uid)) return { uid, admin: true, permisos: {}, competencias: {} };
  const snap = await db.doc(`ligas_usuarios/${uid}`).get();
  const d = snap.exists ? snap.data() : {};
  return { uid, admin: false, permisos: d.permisos || {}, competencias: d.competencias || {} };
}

function puedeManejar(caller, ligaId) {
  return caller.admin || (caller.permisos[ligaId] || []).includes("usuarios");
}

function exigirLiga(caller, ligaId) {
  if (!ligaId || typeof ligaId !== "string") throw new HttpsError("invalid-argument", "Falta la liga");
  if (!puedeManejar(caller, ligaId)) throw new HttpsError("permission-denied", "No podés manejar los usuarios de esta liga");
}

// Quien no es admin general solo toca cuentas cuyas ligas maneja todas
// (si no, podría cambiarle la contraseña a alguien de otra liga).
function exigirTodasSusLigas(caller, datosUsuario) {
  if (caller.admin) return;
  const ligas = Object.keys(datosUsuario.permisos || {});
  if (!ligas.every((l) => puedeManejar(caller, l))) {
    throw new HttpsError("permission-denied", "Este usuario también es de otra liga: solo el admin general puede cambiarle eso");
  }
}

// Quien maneja usuarios limitado a ciertas competencias solo da acceso a esas
// (nunca "todas") y solo toca usuarios que estén dentro de las suyas.
function cubre(caller, ligaId, competencias) {
  const mias = alcanceDe(caller, ligaId);
  if (caller.admin || mias.length === 0) return true;
  return competencias.length > 0 && competencias.every((c) => mias.includes(c));
}

function exigirCubre(caller, ligaId, competencias) {
  if (!cubre(caller, ligaId, competencias)) {
    throw new HttpsError("permission-denied", "Solo podés dar acceso a las competencias que manejás vos");
  }
}

function exigirCubreUsuario(caller, datosUsuario, ligas) {
  for (const l of ligas) {
    if (!cubre(caller, l, alcanceDe(datosUsuario, l))) {
      throw new HttpsError("permission-denied", "Este usuario tiene acceso a competencias que no manejás");
    }
  }
}

function publico(uid, d) {
  return { uid, usuario: d.usuario, nombre: d.nombre || "", permisos: d.permisos || {}, competencias: d.competencias || {} };
}

exports.usuariosLiga = onCall(async (request) => {
  const db = getFirestore();
  const caller = await quienLlama(db, request);
  const { accion, ligaId } = request.data || {};
  const col = db.collection("ligas_usuarios");

  // ── Lista de usuarios de una liga ──
  if (accion === "listar") {
    exigirLiga(caller, ligaId);
    const snap = await col.where("ligas", "array-contains", ligaId).get();
    return {
      usuarios: snap.docs.filter((d) => cubre(caller, ligaId, alcanceDe(d.data(), ligaId)))
        .map((d) => publico(d.id, d.data()))
        .sort((a, b) => a.usuario.localeCompare(b.usuario)),
    };
  }

  // ── Crear un usuario (o darle permisos en esta liga si ya existía) ──
  if (accion === "crear") {
    exigirLiga(caller, ligaId);
    const usuario = normalizarUsuario(request.data.usuario);
    const nombre = String(request.data.nombre || "").trim().slice(0, 60);
    const permisos = limpiarPermisos(request.data.permisos);
    const competencias = limpiarCompetencias(request.data.competencias);
    exigirCubre(caller, ligaId, competencias);
    if (usuario.length < 3) throw new HttpsError("invalid-argument", "El usuario tiene que tener al menos 3 letras o números");
    if (permisos.length === 0) throw new HttpsError("invalid-argument", "Elegí al menos un permiso");

    const existente = await col.where("usuario", "==", usuario).limit(1).get();
    if (!existente.empty) {
      const doc = existente.docs[0];
      if ((doc.data().ligas || []).includes(ligaId)) {
        throw new HttpsError("already-exists", "Ese usuario ya está en esta liga: cambiale los permisos con ✏️");
      }
      await doc.ref.update({
        [`permisos.${ligaId}`]: permisos,
        [`competencias.${ligaId}`]: competencias.length ? competencias : FieldValue.delete(),
        ligas: FieldValue.arrayUnion(ligaId),
        modificadoEn: Date.now(),
        modificadoPor: caller.uid,
      });
      return { ok: true, yaExistia: true, uid: doc.id };
    }

    const password = String(request.data.password || "");
    if (password.length < 6) throw new HttpsError("invalid-argument", "La contraseña tiene que tener al menos 6 caracteres");

    let cuenta;
    try {
      cuenta = await getAuth().createUser({ email: emailDe(usuario), password, displayName: nombre || usuario });
    } catch (e) {
      if (e.code === "auth/email-already-exists") throw new HttpsError("already-exists", "Ese usuario ya existe");
      throw e;
    }
    await col.doc(cuenta.uid).set({
      usuario,
      nombre,
      email: emailDe(usuario),
      permisos: { [ligaId]: permisos },
      competencias: competencias.length ? { [ligaId]: competencias } : {},
      ligas: [ligaId],
      creadoEn: Date.now(),
      creadoPor: caller.uid,
    });
    return { ok: true, yaExistia: false, uid: cuenta.uid };
  }

  // Las demás acciones son sobre un usuario que ya existe
  const uid = request.data.uid;
  if (!uid || typeof uid !== "string") throw new HttpsError("invalid-argument", "Falta el usuario");
  const ref = col.doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "No existe ese usuario");
  const datos = snap.data();

  // ── Cambiar los permisos en una liga (sin permisos = sacarlo de la liga) ──
  if (accion === "permisos") {
    exigirLiga(caller, ligaId);
    exigirCubreUsuario(caller, datos, [ligaId]);
    const permisos = limpiarPermisos(request.data.permisos);
    const competencias = limpiarCompetencias(request.data.competencias);
    if (permisos.length) exigirCubre(caller, ligaId, competencias);
    const nuevos = { ...(datos.permisos || {}) };
    const nuevasComp = { ...(datos.competencias || {}) };
    if (permisos.length) nuevos[ligaId] = permisos;
    else delete nuevos[ligaId];
    if (permisos.length && competencias.length) nuevasComp[ligaId] = competencias;
    else delete nuevasComp[ligaId];

    // Sin ninguna liga, la cuenta ya no sirve: se borra
    if (Object.keys(nuevos).length === 0) {
      await getAuth().deleteUser(uid).catch((e) => { if (e.code !== "auth/user-not-found") throw e; });
      await ref.delete();
      return { ok: true, eliminado: true };
    }
    await ref.update({
      permisos: nuevos,
      competencias: nuevasComp,
      ligas: Object.keys(nuevos),
      modificadoEn: Date.now(),
      modificadoPor: caller.uid,
    });
    return { ok: true, eliminado: false };
  }

  // ── Cambiar la contraseña ──
  if (accion === "password") {
    exigirTodasSusLigas(caller, datos);
    exigirCubreUsuario(caller, datos, Object.keys(datos.permisos || {}));
    if (!caller.admin && !Object.keys(datos.permisos || {}).length) throw new HttpsError("permission-denied", "No autorizado");
    const password = String(request.data.password || "");
    if (password.length < 6) throw new HttpsError("invalid-argument", "La contraseña tiene que tener al menos 6 caracteres");
    await getAuth().updateUser(uid, { password });
    await ref.update({ modificadoEn: Date.now(), modificadoPor: caller.uid });
    return { ok: true };
  }

  // ── Cambiar el nombre que se muestra ──
  if (accion === "nombre") {
    exigirTodasSusLigas(caller, datos);
    exigirCubreUsuario(caller, datos, Object.keys(datos.permisos || {}));
    if (!caller.admin && !Object.keys(datos.permisos || {}).length) throw new HttpsError("permission-denied", "No autorizado");
    const nombre = String(request.data.nombre || "").trim().slice(0, 60);
    await ref.update({ nombre, modificadoEn: Date.now(), modificadoPor: caller.uid });
    return { ok: true };
  }

  throw new HttpsError("invalid-argument", "Acción desconocida");
});

exports._test = { normalizarUsuario, emailDe, limpiarPermisos };
