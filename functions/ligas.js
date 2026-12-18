// Resumen de partidos de la app de ligas (liga-torneos.vercel.app).
//
// La app pública leía todos los partidos de una categoría (uno por uno) cada vez que
// alguien abría una tabla: ~180 lecturas por tabla y ~1.300 por tabla general.
// Ahora lee un solo documento por categoría con todos los partidos juntos:
//
//   ligas/{liga}/temporadas/{t}/competencias/{c}/zonas/{z}/resumenPartidos/{categoria}
//     { partidos: { [idPartido]: datos del partido }, completo: true, actualizadoEn }
//
// Esta función lo mantiene al día: cada vez que se guarda, cambia o borra un partido,
// copia ese partido (tal como está en la base en ese momento) al resumen.
// Si el resumen de la categoría no existe, lo arma completo leyendo todos los partidos.
// La app pública solo usa el resumen si tiene completo: true; si no, lee como antes.

const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { getFirestore, FieldPath, FieldValue } = require("firebase-admin/firestore");

const RUTA_PARTIDO = "ligas/{ligaId}/temporadas/{tempId}/competencias/{compId}/zonas/{zonaId}/categorias/{catId}/partidos/{partidoId}";

function refResumen(db, p) {
  return db.doc(`ligas/${p.ligaId}/temporadas/${p.tempId}/competencias/${p.compId}/zonas/${p.zonaId}/resumenPartidos/${p.catId}`);
}

// Arma el resumen completo de una categoría desde los partidos.
async function armarResumen(db, p) {
  const snap = await db.collection(`ligas/${p.ligaId}/temporadas/${p.tempId}/competencias/${p.compId}/zonas/${p.zonaId}/categorias/${p.catId}/partidos`).get();
  return {
    partidos: Object.fromEntries(snap.docs.map(d => [d.id, d.data()])),
    completo: true,
    actualizadoEn: FieldValue.serverTimestamp(),
  };
}

const actualizarResumenPartidos = onDocumentWritten({ document: RUTA_PARTIDO, retry: true }, async (event) => {
  // Si un reintento llega muy tarde, no se insiste (el botón "Reconstruir" lo arregla)
  if (Date.now() - new Date(event.time).getTime() > 60 * 60 * 1000) return;

  const db = getFirestore();
  const p = event.params;
  // Si se está borrando la zona entera (o más), no se rearma el resumen
  if (!event.data?.after?.exists && await require("./borrarLigas").seEstaBorrando(db, event.document)) return;
  const resumen = refResumen(db, p);
  // Se lee el partido como está AHORA (no como vino en el evento): si se guardó dos
  // veces seguidas, o es un reintento, igual queda el último dato.
  const actual = await db.doc(event.document).get();
  const valor = actual.exists ? actual.data() : FieldValue.delete();

  try {
    await resumen.update(new FieldPath("partidos", p.partidoId), valor, "actualizadoEn", FieldValue.serverTimestamp());
  } catch (err) {
    if (err.code !== 5) throw err; // 5 = NOT_FOUND: todavía no hay resumen de esta categoría
    try {
      await resumen.create(await armarResumen(db, p));
    } catch (err2) {
      if (err2.code !== 6) throw err2; // 6 = ALREADY_EXISTS: otro partido lo creó recién
      await resumen.update(new FieldPath("partidos", p.partidoId), valor, "actualizadoEn", FieldValue.serverTimestamp());
    }
  }
});

module.exports = { actualizarResumenPartidos, armarResumen };
