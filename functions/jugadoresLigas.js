// Datos privados de los jugadores de las ligas (DNI y fecha de nacimiento).
//
// Todo lo que está dentro de "ligas" se lee sin sesión porque lo usa el sitio, así que:
//
//   ligas/{liga}/jugadores/{id}   lo público: nombre, club, categoría... y personaId
//   ligas_jugadores/{id}          lo privado: { ligaId, competenciaId, dni, fechaNacimiento, personaId }
//                                 (el mismo id que la ficha pública)
//   ligas_personas/{liga}_{dni}   { personaId }: solo la usa este archivo
//
// personaId es un número al azar por persona y liga: el mismo DNI lleva el mismo en todas sus
// fichas. Con eso el sitio y el panel reconocen a un jugador en otro torneo sin conocer su DNI
// (no se calcula a partir del DNI, porque se podría averiguar probando).

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const PRIVADOS = ["dni", "fechaNacimiento"];
const ID_VALIDO = /^[A-Za-z0-9_-]{1,128}$/;

// "12.345.678" y "12345678" son la misma persona
const claveDni = dni => String(dni ?? "").replace(/[^0-9A-Za-z]/g, "").toUpperCase();
const refPersona = (db, ligaId, clave) => db.doc(`ligas_personas/${ligaId}_${clave}`);
const refPublica = (db, ligaId, id) => db.doc(`ligas/${ligaId}/jugadores/${id}`);
const refPrivada = (db, id) => db.doc(`ligas_jugadores/${id}`);
const nuevoId = db => db.collection("ligas_personas").doc().id;

// Borra lo privado de una ficha y, si era la última de esa persona en la liga, también su
// número (así no queda guardado el DNI de alguien que ya no está)
async function borrarPrivada(db, ligaId, ref) {
  await db.runTransaction(async t => {
    const v = await t.get(ref);
    if (!v.exists) return;
    const { personaId, dni } = v.data();
    const clave = claveDni(dni);
    let ultima = false;
    if (personaId && clave) {
      const otras = await t.get(db.collection("ligas_jugadores").where("personaId", "==", personaId).limit(2));
      ultima = otras.docs.every(d => d.id === ref.id);
    }
    t.delete(ref);
    if (ultima) t.delete(refPersona(db, ligaId, clave));
  });
}

// ── Al cambiar la ficha pública ──────────────────────────────────────────────
// - Se borró: se borra lo privado.
// - Cambió de competencia: también en lo privado (de eso dependen los permisos).
// - Llegó con DNI o nacimiento (un panel abierto con la versión anterior): se pasa a lo privado.
const sincronizarJugadorLigas = onDocumentWritten({ document: "ligas/{ligaId}/jugadores/{jugadorId}", retry: true }, async (event) => {
  const { ligaId, jugadorId } = event.params;
  const db = getFirestore();
  const a = event.data?.before?.exists ? event.data.before.data() : null;
  const b = event.data?.after?.exists ? event.data.after.data() : null;
  const ref = refPrivada(db, jugadorId);
  if (!b) {
    // Los avisos pueden llegar tarde: solo si la ficha de verdad ya no está
    if (!(await refPublica(db, ligaId, jugadorId).get()).exists) await borrarPrivada(db, ligaId, ref);
    return;
  }
  const cambios = {};
  for (const k of PRIVADOS) if (b[k] && b[k] !== a?.[k]) cambios[k] = String(b[k]);
  const comp = b.competenciaId || "";
  const cambioComp = !!a && (a.competenciaId || "") !== comp;
  if (!Object.keys(cambios).length && !cambioComp) return;
  const priv = (await ref.get()).data();
  if (!Object.keys(cambios).length && !priv) return;
  for (const k of PRIVADOS) if (b[k] && priv?.[k] === undefined) cambios[k] = String(b[k]);   // que no quede a medias
  await ref.set({ ligaId, competenciaId: comp, ...cambios }, { merge: true });
});

// ── Al cambiar lo privado ────────────────────────────────────────────────────
// Le pone a la ficha pública el personaId de su DNI (si es la primera vez, lo crea).
const identificarJugadorLigas = onDocumentWritten({ document: "ligas_jugadores/{jugadorId}", retry: true }, async (event) => {
  const a = event.data?.before?.exists ? event.data.before.data() : null;
  const b = event.data?.after?.exists ? event.data.after.data() : null;
  if (!b || !b.ligaId) return;
  const mismo = !!a && claveDni(a.dni) === claveDni(b.dni);
  if (mismo || (!a && b.personaId)) return;      // ya identificado (la copia inicial lo trae puesto)
  const db = getFirestore();
  const { jugadorId } = event.params;
  await db.runTransaction(async t => {
    const ref = refPrivada(db, jugadorId);
    const v = await t.get(ref);
    if (!v.exists) return;
    const { ligaId, dni, personaId: antes = "" } = v.data();   // lo de ahora, no lo del aviso
    const pub = refPublica(db, ligaId, jugadorId);
    const clave = claveDni(dni);
    const [p, persona] = await Promise.all([t.get(pub), clave ? t.get(refPersona(db, ligaId, clave)) : null]);
    const personaId = !clave ? "" : persona.exists ? persona.data().personaId : nuevoId(db);
    if (clave && !persona.exists) t.set(refPersona(db, ligaId, clave), { personaId, ligaId });
    const valor = personaId || FieldValue.delete();
    if (p.exists && (p.data().personaId || "") !== personaId) t.update(pub, { personaId: valor });
    if (antes !== personaId) t.update(ref, { personaId: valor });
  });
});

// ── Lo que pide el panel ─────────────────────────────────────────────────────

async function quienLlama(db, request) {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Tenés que iniciar sesión");
  const [u, l] = await Promise.all([db.doc(`Usuarios/${uid}`).get(), db.doc(`ligas_usuarios/${uid}`).get()]);
  if (u.exists && String(u.data().rol || u.data().Rol || "").toLowerCase() === "admin") return { admin: true, permisos: {} };
  if (!l.exists) throw new HttpsError("permission-denied", "No tenés permisos en el panel");
  return { admin: false, permisos: l.data().permisos || {} };
}

// Fichas de un DNI en la liga. Devuelve solo lo público: quien carga goles puede agregar un
// refuerzo por su DNI sin tener permiso para ver los DNI.
async function buscar(db, ligaId, dni) {
  const clave = claveDni(dni);
  if (clave.length < 6) throw new HttpsError("invalid-argument", "Escribí el DNI completo");
  const persona = await refPersona(db, ligaId, clave).get();
  // Sin número todavía: puede ser una ficha vieja que no se pasó
  const jugadores = db.collection(`ligas/${ligaId}/jugadores`);
  const s = await (persona.exists ? jugadores.where("personaId", "==", persona.data().personaId) : jugadores.where("dni", "==", String(dni).trim())).get();
  return {
    fichas: s.docs.map(d => {
      const j = d.data();
      return { docId: d.id, apellido: j.apellido || "", nombre: j.nombre || "", clubId: j.clubId || "", categoriaId: j.categoriaId || "", competenciaId: j.competenciaId || "", fotoUrl: j.fotoUrl || "", personaId: j.personaId || "" };
    }),
  };
}

// ── Pasar los datos que ya estaban cargados ──────────────────────────────────
// Primero "copiar" (no borra nada) y recién después, con todo comprobado, "limpiar".

const tiene = d => PRIVADOS.some(k => !!d[k]);
// Lo que está en lo público y todavía no en lo privado
const falta = (pub, priv) => PRIVADOS.filter(k => pub[k] && priv?.[k] === undefined);
const igualQue = (pub, priv) => PRIVADOS.every(k => !pub[k] || String(pub[k]) === String(priv?.[k] ?? ""));

async function leerTodo(db, ligaId) {
  const [pub, priv, sus] = await Promise.all([
    db.collection(`ligas/${ligaId}/jugadores`).get(),
    db.collection("ligas_jugadores").where("ligaId", "==", ligaId).get(),
    db.collectionGroup("suspensiones").get(),
  ]);
  return {
    pub: pub.docs, priv: new Map(priv.docs.map(d => [d.id, d.data()])),
    sus: sus.docs.filter(d => d.ref.path.startsWith(`ligas/${ligaId}/`) && "jugadorDni" in d.data()),
  };
}

function resumen({ pub, priv, sus }) {
  const publicos = pub.map(d => ({ id: d.id, ...d.data() }));
  const expuestos = publicos.filter(d => PRIVADOS.some(k => k in d));
  return {
    jugadores: publicos.length,
    expuestos: expuestos.length + sus.length,
    copiados: priv.size,
    sinCopiar: publicos.filter(d => falta(d, priv.get(d.id)).length).length,
    distintos: publicos.filter(d => tiene(d) && !falta(d, priv.get(d.id)).length && !igualQue(d, priv.get(d.id))).length,
    sinIdentificar: publicos.filter(d => claveDni(priv.get(d.id)?.dni) && !d.personaId).length,
  };
}

// Muchas escrituras juntas. Si alguna falla, al terminar da error (no sigue de largo)
function escribirMuchos(db) {
  const bw = db.bulkWriter();
  const errores = [];
  const anotar = p => { p.catch(e => errores.push(e)); };
  return {
    set: (ref, datos) => anotar(bw.set(ref, datos)),
    update: (ref, datos) => anotar(bw.update(ref, datos)),
    async terminar() {
      await bw.close();
      if (errores.length) throw new HttpsError("internal", `${errores.length} fichas no se pudieron guardar (${errores[0].message}). Probá de nuevo.`);
    },
  };
}

async function copiar(db, ligaId) {
  const { pub, priv } = await leerTodo(db, ligaId);
  const personas = new Map((await db.collection("ligas_personas").where("ligaId", "==", ligaId).get()).docs
    .map(d => [d.id.slice(ligaId.length + 1), d.data().personaId]));
  const lote = escribirMuchos(db);
  for (const d of pub) {
    const j = d.data();
    const dni = priv.get(d.id)?.dni ?? j.dni;       // si ya estaba copiado, vale lo privado
    const clave = claveDni(dni);
    if (clave && !personas.has(clave)) {
      personas.set(clave, nuevoId(db));
      lote.set(refPersona(db, ligaId, clave), { personaId: personas.get(clave), ligaId });
    }
    const personaId = clave ? personas.get(clave) : "";
    if (tiene(j) && !priv.has(d.id)) {
      lote.set(refPrivada(db, d.id), {
        ligaId, competenciaId: j.competenciaId || "", dni: String(j.dni ?? ""), fechaNacimiento: String(j.fechaNacimiento ?? ""),
        ...(personaId ? { personaId } : {}),
      });
    } else if (falta(j, priv.get(d.id)).length) {
      lote.update(refPrivada(db, d.id), Object.fromEntries(falta(j, priv.get(d.id)).map(k => [k, String(j[k])])));
    }
    if (personaId && j.personaId !== personaId) lote.update(d.ref, { personaId });
  }
  await lote.terminar();
}

async function limpiar(db, ligaId) {
  const todo = await leerTodo(db, ligaId);
  const r = resumen(todo);
  if (r.sinCopiar || r.sinIdentificar) throw new HttpsError("failed-precondition", "Hay fichas sin copiar: primero hay que copiar los datos.");
  const lote = escribirMuchos(db);
  todo.pub.filter(d => PRIVADOS.some(k => k in d.data()))
    .forEach(d => lote.update(d.ref, Object.fromEntries(PRIVADOS.map(k => [k, FieldValue.delete()]))));
  todo.sus.forEach(d => lote.update(d.ref, { jugadorDni: FieldValue.delete() }));
  await lote.terminar();
}

const jugadoresLigas = onCall({ timeoutSeconds: 540, memory: "512MiB" }, async (request) => {
  const db = getFirestore();
  const { accion, ligaId, dni } = request.data || {};
  if (!ID_VALIDO.test(String(ligaId || ""))) throw new HttpsError("invalid-argument", "Falta la liga");
  const caller = await quienLlama(db, request);
  if (accion === "buscarDni") {
    const suyos = caller.permisos[ligaId] || [];
    if (!caller.admin && !["jugadores", "goleadores", "tarjetas"].some(p => suyos.includes(p))) throw new HttpsError("permission-denied", "No tenés permiso en esta liga");
    return buscar(db, ligaId, dni);
  }
  if (!caller.admin) throw new HttpsError("permission-denied", "Solo el admin general");
  if (accion === "copiar") await copiar(db, ligaId);
  else if (accion === "limpiar") await limpiar(db, ligaId);
  else if (accion !== "revisar") throw new HttpsError("invalid-argument", "Acción desconocida");
  return resumen(await leerTodo(db, ligaId));
});

module.exports = { sincronizarJugadorLigas, identificarJugadorLigas, jugadoresLigas };
