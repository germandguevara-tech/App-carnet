// Borrados seguros de la app de ligas (panel /admin).
//
// Borrar desde el panel dejaba datos sueltos: Firestore no borra lo que está "adentro" de un
// documento, y varias carpetas de partidos ni siquiera tienen documento propio, así que el
// panel no las ve. Esta función:
//   - "revisar": cuenta qué se pierde (partidos, jugados, zonas, clubes, jugadores...) y dice
//     si no se puede borrar (un club o categoría que se usa en una zona o tiene jugadores).
//   - "borrar": vuelve a revisar, pide escribir el nombre si hay partidos jugados o contenido,
//     y borra todo junto desde el servidor (incluidos los jugadores de la competencia).
// Deja una sola entrada en el registro de cambios ("Borró zona X: 45 partidos, 20 jugados")
// y marca el borrado en ligas_borrados para que el registro y el resumen no reaccionen a
// cada documento que se borra adentro.
// Tipo "fixture": borra solo los partidos de una zona (y su resumen) y la deja sin publicar,
// para volver a armar el fixture. No se puede si ya hay partidos jugados.

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");

const TIPOS = ["liga", "temporada", "competencia", "zona", "club", "categoria", "fixture"];
const UNA_HORA = 60 * 60 * 1000;

// ── Quién llama y qué puede ─────────────────────────────────────────────────

async function quienLlama(db, request) {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Tenés que iniciar sesión");
  const u = await db.doc(`Usuarios/${uid}`).get();
  if (u.exists && String(u.data().rol || u.data().Rol || "").toLowerCase() === "admin") {
    return { uid, admin: true, nombre: "Admin" };
  }
  const l = await db.doc(`ligas_usuarios/${uid}`).get();
  if (!l.exists) throw new HttpsError("permission-denied", "No tenés permisos en el panel");
  const d = l.data();
  return { uid, admin: false, nombre: d.nombre || d.usuario || "Usuario", permisos: d.permisos || {}, competencias: d.competencias || {} };
}

function exigirPermiso(caller, tipo, ligaId, competenciaId) {
  if (caller.admin) return;
  if (tipo === "liga") throw new HttpsError("permission-denied", "Solo el admin general borra ligas");
  const armado = (caller.permisos[ligaId] || []).includes("armado");
  const limite = caller.competencias[ligaId] || [];
  if (!armado) throw new HttpsError("permission-denied", "Necesitás el permiso Armado");
  if (tipo === "temporada" || tipo === "competencia") {
    if (limite.length) throw new HttpsError("permission-denied", "Estás limitado a algunas competencias: no podés borrar temporadas ni competencias");
    return;
  }
  if (limite.length && !limite.includes(competenciaId)) {
    throw new HttpsError("permission-denied", "No manejás esa competencia");
  }
}

// ── Rutas ────────────────────────────────────────────────────────────────────

const ID_VALIDO = /^[A-Za-z0-9_-]{1,128}$/;

function rutaDe(d) {
  const ids = ["ligaId", "temporadaId", "competenciaId", "id"];
  for (const k of ids) if (d[k] !== undefined && !ID_VALIDO.test(String(d[k]))) throw new HttpsError("invalid-argument", "Dato inválido");
  const liga = `ligas/${d.ligaId}`;
  const temp = `${liga}/temporadas/${d.temporadaId}`;
  const comp = `${temp}/competencias/${d.competenciaId}`;
  switch (d.tipo) {
    case "liga":        return liga;
    case "temporada":   return temp;
    case "competencia": return comp;
    case "zona":        return `${comp}/zonas/${d.id}`;
    case "fixture":     return `${comp}/zonas/${d.id}`;
    case "club":        return `${comp}/clubes/${d.id}`;
    case "categoria":   return `${comp}/categorias/${d.id}`;
  }
  throw new HttpsError("invalid-argument", "Tipo inválido");
}

// Rutas de documento de las que cuelga esta (incluida ella): ligas/L, ligas/L/temporadas/t, ...
function ancestros(ruta) {
  const s = ruta.split("/");
  const out = [];
  for (let i = 2; i <= s.length; i += 2) out.push(s.slice(0, i).join("/"));
  return out;
}

// ¿Este documento se está borrando como parte de un borrado grande? (lo usan el registro
// y el resumen de partidos para no reaccionar a cada documento borrado)
//   datos: el documento borrado; si es un jugador, se mira también su competencia
async function seEstaBorrando(db, ruta, datos) {
  const lista = ancestros(ruta);
  const liga = ruta.split("/").slice(0, 2).join("/");
  if (datos?.temporadaId && datos?.competenciaId) {
    lista.push(`${liga}/temporadas/${datos.temporadaId}`, `${liga}/temporadas/${datos.temporadaId}/competencias/${datos.competenciaId}`);
  }
  if (!lista.length) return false;
  const s = await db.collection("ligas_borrados").where("ruta", "in", lista.slice(0, 30)).get();
  return s.docs.some(d => Date.now() - (d.data().cuando?.toMillis?.() || 0) < UNA_HORA);
}

// ── Contar ───────────────────────────────────────────────────────────────────

async function contar(q) {
  return (await q.count().get()).data().count;
}

// Partidos de una zona (las carpetas de categorías pueden no tener documento propio)
async function contarZona(zonaRef) {
  const cats = await zonaRef.collection("categorias").listDocuments();
  let partidos = 0, jugados = 0, interzonales = 0;
  await Promise.all(cats.map(async c => {
    const [t, j, i] = await Promise.all([
      contar(c.collection("partidos")),
      contar(c.collection("partidos").where("jugado", "==", true)),
      contar(c.collection("partidos").where("esInterzonal", "==", true)),
    ]);
    partidos += t; jugados += j; interzonales += i;
  }));
  return { partidos, jugados, interzonales };
}

async function contarCompetencia(db, ligaId, compRef) {
  const zonas = await compRef.collection("zonas").listDocuments();
  const porZona = await Promise.all(zonas.map(contarZona));
  const [clubes, categorias, jugadores] = await Promise.all([
    contar(compRef.collection("clubes")),
    contar(compRef.collection("categorias")),
    contar(db.collection(`ligas/${ligaId}/jugadores`).where("competenciaId", "==", compRef.id)),
  ]);
  return {
    zonas: zonas.length, clubes, categorias, jugadores,
    partidos: porZona.reduce((s, z) => s + z.partidos, 0),
    jugados: porZona.reduce((s, z) => s + z.jugados, 0),
  };
}

function sumar(lista) {
  const total = {};
  for (const c of lista) for (const [k, v] of Object.entries(c)) total[k] = (total[k] || 0) + v;
  return total;
}

// ── Revisar ──────────────────────────────────────────────────────────────────

async function revisar(db, d) {
  const ruta = rutaDe(d);
  const ref = db.doc(ruta);
  const snap = await ref.get();
  const nombre = snap.exists ? (snap.data().nombre || String(snap.data().anio || "") || d.id || "") : "";
  const cuenta = {};
  const bloqueos = [];
  const compRef = d.competenciaId ? db.doc(rutaDe({ ...d, tipo: "competencia" })) : null;

  if (d.tipo === "zona" || d.tipo === "fixture") {
    Object.assign(cuenta, await contarZona(ref));
    // un interzonal también está en la otra zona: si se borra de un lado, el otro queda suelto
    if (cuenta.interzonales) bloqueos.push("Tiene partidos interzonales con otra zona: primero hay que deshacerlos desde el fixture.");
    delete cuenta.interzonales;   // no es algo que se muestre en la cuenta del borrado
  }
  if (d.tipo === "fixture") {
    if (cuenta.jugados) bloqueos.push(`Ya hay ${cuenta.jugados} partido${cuenta.jugados === 1 ? "" : "s"} jugado${cuenta.jugados === 1 ? "" : "s"}: el fixture no se puede borrar.`);
  } else if (d.tipo === "competencia") {
    Object.assign(cuenta, await contarCompetencia(db, d.ligaId, ref));
  } else if (d.tipo === "temporada" || d.tipo === "liga") {
    const temps = d.tipo === "liga" ? await ref.collection("temporadas").listDocuments() : [ref];
    const comps = (await Promise.all(temps.map(t => t.collection("competencias").listDocuments()))).flat();
    Object.assign(cuenta, sumar(await Promise.all(comps.map(c => contarCompetencia(db, d.ligaId, c)))));
    cuenta.competencias = comps.length;
    if (d.tipo === "liga") {
      cuenta.temporadas = temps.length;
      cuenta.jugadores = await contar(ref.collection("jugadores"));
    }
  } else if (d.tipo === "club" || d.tipo === "categoria") {
    const campo = d.tipo === "club" ? "clubId" : "categoriaId";
    const [zonas, jugadores] = await Promise.all([
      compRef.collection("zonas").get(),
      contar(db.collection(`ligas/${d.ligaId}/jugadores`).where("competenciaId", "==", d.competenciaId).where(campo, "==", d.id)),
    ]);
    const enZonas = zonas.docs.filter(z => {
      const x = z.data();
      if (d.tipo === "club") {
        return (x.clubesParticipantes || []).includes(d.id) || (x.grupos || []).some(g => (g.clubes || []).includes(d.id));
      }
      return (x.categoriasParticipantes || []).includes(d.id);
    }).map(z => z.data().nombre || z.id);
    if (enZonas.length) bloqueos.push(`Participa en: ${enZonas.join(", ")}. Sacalo primero de la zona (pestaña Participantes).`);
    if (jugadores) bloqueos.push(`Tiene ${jugadores} jugador${jugadores === 1 ? "" : "es"} cargado${jugadores === 1 ? "" : "s"}.`);
    // ¿Aparece en partidos ya armados?
    let partidos = 0;
    for (const z of zonas.docs) {
      if (d.tipo === "categoria") {
        partidos += await contar(z.ref.collection("categorias").doc(d.id).collection("partidos"));
      } else {
        const cats = await z.ref.collection("categorias").listDocuments();
        for (const c of cats) {
          partidos += await contar(c.collection("partidos").where("localId", "==", d.id));
          partidos += await contar(c.collection("partidos").where("visitanteId", "==", d.id));
        }
      }
    }
    if (partidos) bloqueos.push(`Tiene ${partidos} partido${partidos === 1 ? "" : "s"} en el fixture.`);
    cuenta.jugadores = jugadores;
  }

  const hayContenido = Object.values(cuenta).some(v => v > 0);
  const pideNombre = d.tipo !== "fixture" && (cuenta.jugados || 0) > 0 || (["liga", "temporada", "competencia"].includes(d.tipo) && hayContenido);
  return { ruta, existe: snap.exists, nombre, cuenta, bloqueos, pideNombre };
}

// ── Texto para el registro ──────────────────────────────────────────────────

function describirCuenta(c) {
  const partes = [];
  const n = (v, uno, varios) => `${v} ${v === 1 ? uno : varios}`;
  if (c.temporadas) partes.push(n(c.temporadas, "temporada", "temporadas"));
  if (c.competencias) partes.push(n(c.competencias, "competencia", "competencias"));
  if (c.zonas) partes.push(n(c.zonas, "zona", "zonas"));
  if (c.partidos) partes.push(`${n(c.partidos, "partido", "partidos")} (${c.jugados || 0} jugados)`);
  if (c.clubes) partes.push(n(c.clubes, "club", "clubes"));
  if (c.categorias) partes.push(n(c.categorias, "categoría", "categorías"));
  if (c.jugadores) partes.push(n(c.jugadores, "jugador", "jugadores"));
  return partes;
}

const NOMBRE_TIPO = { fixture: "fixture", liga: "liga", temporada: "temporada", competencia: "competencia", zona: "zona", club: "club", categoria: "categoría" };

function normalizar(t) {
  return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

// ── La función ───────────────────────────────────────────────────────────────

const borrarLigas = onCall({ timeoutSeconds: 540, memory: "512MiB" }, async (request) => {
  const db = getFirestore();
  const d = request.data || {};
  if (!TIPOS.includes(d.tipo) || !d.ligaId) throw new HttpsError("invalid-argument", "Faltan datos");
  if (["temporada", "competencia", "zona", "club", "categoria", "fixture"].includes(d.tipo) && !d.temporadaId) throw new HttpsError("invalid-argument", "Faltan datos");
  if (["competencia", "zona", "club", "categoria", "fixture"].includes(d.tipo) && !d.competenciaId) throw new HttpsError("invalid-argument", "Faltan datos");
  if (["zona", "club", "categoria", "fixture"].includes(d.tipo) && !d.id) throw new HttpsError("invalid-argument", "Faltan datos");

  const caller = await quienLlama(db, request);
  exigirPermiso(caller, d.tipo, d.ligaId, d.competenciaId);

  const r = await revisar(db, d);
  if (d.accion === "revisar") return r;
  if (d.accion !== "borrar") throw new HttpsError("invalid-argument", "Acción desconocida");

  if (!r.existe) throw new HttpsError("not-found", "Ya no existe");
  if (r.bloqueos.length) throw new HttpsError("failed-precondition", r.bloqueos.join(" "));
  if (r.pideNombre && normalizar(d.confirmacion) !== normalizar(r.nombre)) {
    throw new HttpsError("failed-precondition", `Para confirmar, escribí el nombre exacto: ${r.nombre}`);
  }

  if (d.tipo === "fixture") return borrarFixture(db, d, r, caller);

  // Marca: el registro y el resumen ignoran lo que se borre adentro durante la próxima hora
  await db.collection("ligas_borrados").add({
    ruta: r.ruta, ligaId: d.ligaId, tipo: d.tipo, nombre: r.nombre, quienUid: caller.uid,
    cuando: FieldValue.serverTimestamp(), vence: Timestamp.fromMillis(Date.now() + 365 * 24 * UNA_HORA),
  });

  // Jugadores de las competencias que se borran (viven en ligas/{liga}/jugadores)
  if (d.tipo === "competencia" || d.tipo === "temporada") {
    const comps = d.tipo === "competencia"
      ? [d.competenciaId]
      : (await db.doc(r.ruta).collection("competencias").listDocuments()).map(c => c.id);
    for (const compId of comps) {
      const jug = await db.collection(`ligas/${d.ligaId}/jugadores`).where("competenciaId", "==", compId).get();
      const bw = db.bulkWriter();
      jug.docs.forEach(j => bw.delete(j.ref));
      await bw.close();
    }
  }

  await borrarPrivado(db, d, r);
  await db.recursiveDelete(db.doc(r.ruta));

  const s = r.ruta.split("/");
  const id = k => { const i = s.indexOf(k); return i >= 0 ? s[i + 1] : ""; };
  await db.collection("ligas_registro").add({
    ligaId: d.ligaId,
    temporadaId: id("temporadas"),
    competenciaId: id("competencias"),
    zonaId: id("zonas"),
    categoriaId: d.tipo === "categoria" ? d.id : "",
    ruta: r.ruta,
    tipo: NOMBRE_TIPO[d.tipo],
    accion: "borró",
    titulo: r.nombre,
    cambios: describirCuenta(r.cuenta).map(p => `Se borró con: ${p}`),
    antes: null,
    despues: null,
    quienUid: caller.uid,
    quienNombre: caller.nombre,
    cuando: FieldValue.serverTimestamp(),
    vence: Timestamp.fromMillis(Date.now() + 365 * 24 * UNA_HORA),
  });

  return { borrado: true, cuenta: r.cuenta };
});

// Lo que se guarda fuera de "ligas" porque tiene DNI: los directivos y las observaciones
// internas de las sanciones (cada una lleva el mismo id que su sanción).
async function borrarPrivado(db, d, r) {
  const refs = [];
  const sumar = async consulta => refs.push(...(await consulta.get()).docs.map(x => x.ref));
  const deLiga = col => db.collection(col).where("ligaId", "==", d.ligaId);
  if (d.tipo === "liga") {
    await sumar(deLiga("ligas_directivos"));
    await sumar(deLiga("ligas_notas"));
  } else if (d.tipo === "competencia" || d.tipo === "temporada") {
    const comps = d.tipo === "competencia"
      ? [d.competenciaId]
      : (await db.doc(r.ruta).collection("competencias").listDocuments()).map(c => c.id);
    for (const c of comps) {
      await sumar(deLiga("ligas_directivos").where("competenciaId", "==", c));
      await sumar(deLiga("ligas_notas").where("competenciaId", "==", c));
    }
  } else if (d.tipo === "club") {
    await sumar(deLiga("ligas_directivos").where("competenciaId", "==", d.competenciaId).where("clubId", "==", d.id));
  } else if (d.tipo === "zona") {
    const sus = await db.doc(r.ruta).collection("suspensiones").listDocuments();
    refs.push(...sus.map(s => db.doc(`ligas_notas/${s.id}`)));
  }
  const bw = db.bulkWriter();
  refs.forEach(x => bw.delete(x));
  await bw.close();
}

// Borra los partidos de la zona (todas las carpetas de categorías, tengan o no documento)
// y su resumen, y deja la zona sin publicar. La marca va por carpeta de categoría: así el
// registro y el resumen ignoran los partidos borrados, pero no lo demás de la zona.
async function borrarFixture(db, d, r, caller) {
  const zona = db.doc(r.ruta);
  const cats = await zona.collection("categorias").listDocuments();
  const vence = Timestamp.fromMillis(Date.now() + 365 * 24 * UNA_HORA);
  for (const c of cats) {
    await db.collection("ligas_borrados").add({
      ruta: c.path, ligaId: d.ligaId, tipo: "fixture", nombre: r.nombre, quienUid: caller.uid,
      cuando: FieldValue.serverTimestamp(), vence,
    });
  }
  for (const c of cats) await db.recursiveDelete(c.collection("partidos"));
  const resumenes = await zona.collection("resumenPartidos").listDocuments();
  const bw = db.bulkWriter();
  resumenes.forEach(x => bw.delete(x));
  await bw.close();
  await zona.update({ publicado: false, fixtureBase: [], gruposFixtureConf: {} });

  const s = r.ruta.split("/");
  const id = k => { const i = s.indexOf(k); return i >= 0 ? s[i + 1] : ""; };
  await db.collection("ligas_registro").add({
    ligaId: d.ligaId,
    temporadaId: id("temporadas"),
    competenciaId: id("competencias"),
    zonaId: id("zonas"),
    categoriaId: "",
    ruta: r.ruta,
    tipo: "fixture",
    accion: "borró",
    titulo: `Fixture de ${r.nombre}`,
    cambios: [`Se borraron ${r.cuenta.partidos || 0} partidos sin jugar para volver a armar el fixture`],
    antes: null,
    despues: null,
    quienUid: caller.uid,
    quienNombre: caller.nombre,
    cuando: FieldValue.serverTimestamp(),
    vence,
  });
  return { borrado: true, cuenta: r.cuenta };
}

module.exports = { borrarLigas, seEstaBorrando, _test: { ancestros, rutaDe, revisar, describirCuenta } };
