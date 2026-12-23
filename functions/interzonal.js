// Partidos interzonales de la app de ligas.
//
// Un interzonal es un partido entre un club de una zona y uno de otra zona de la misma
// competencia. Se guarda dos veces, con el MISMO id de documento, una en cada zona:
//   zonas/{A}/categorias/{cat}/partidos/{id}   { esInterzonal: true, interzonal: { zonaId: B, ... } }
//   zonas/{B}/categorias/{cat}/partidos/{id}   { esInterzonal: true, interzonal: { zonaId: A, ... } }
// Así cada zona lo ve en su fixture y cada club suma en la tabla de su zona (la tabla
// solo cuenta a los clubes de la zona). La fecha (número y día) es de cada zona.
//
// Esta función copia el resultado de una copia a la otra: se carga en cualquiera de las
// dos zonas y queda igual en las dos. Solo escribe si algo es distinto, así no se repite.

const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { getFirestore } = require("firebase-admin/firestore");

const RUTA_PARTIDO = "ligas/{ligaId}/temporadas/{tempId}/competencias/{compId}/zonas/{zonaId}/categorias/{catId}/partidos/{partidoId}";

// Lo que se juega es lo mismo en las dos zonas. El número de fecha y el día no se copian.
const CAMPOS = [
  "jugado", "golesLocal", "golesVisitante", "goles", "tarjetas", "refuerzos",
  "wo", "woDescuento", "perdidoAmbos", "postergado", "fechaReprogramada",
  "localId", "visitanteId", "localNombre", "visitanteNombre",
];

const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const copiarInterzonal = onDocumentWritten({ document: RUTA_PARTIDO, retry: true }, async (event) => {
  if (Date.now() - new Date(event.time).getTime() > 60 * 60 * 1000) return;
  const despues = event.data?.after?.exists ? event.data.after.data() : null;
  if (!despues?.esInterzonal || !despues.interzonal?.zonaId) return;   // borrados y partidos comunes: nada

  const db = getFirestore();
  const p = event.params;
  const gemelo = db.doc(`ligas/${p.ligaId}/temporadas/${p.tempId}/competencias/${p.compId}/zonas/${despues.interzonal.zonaId}/categorias/${p.catId}/partidos/${p.partidoId}`);

  // Se lee el partido como está AHORA (si se guardó dos veces seguidas, gana el último)
  const actual = (await db.doc(event.document).get()).data();
  if (!actual?.esInterzonal) return;

  await db.runTransaction(async tx => {
    const g = await tx.get(gemelo);
    if (!g.exists) return;                       // se deshizo el interzonal
    const otro = g.data();
    const cambios = {};
    CAMPOS.forEach(c => { if (!igual(actual[c], otro[c])) cambios[c] = actual[c] ?? null; });
    if (Object.keys(cambios).length) tx.update(gemelo, cambios);
  });
});

module.exports = { copiarInterzonal, CAMPOS };
