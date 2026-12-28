function urlVisualizacion(urlDrive, sz = 80) {
  if (!urlDrive) return "";
  const m1 = urlDrive.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (m1) return `https://drive.google.com/thumbnail?id=${m1[1]}&sz=w${sz}`;
  const m2 = urlDrive.match(/id=([a-zA-Z0-9_-]+)/);
  if (m2) return `https://drive.google.com/thumbnail?id=${m2[1]}&sz=w${sz}`;
  return urlDrive;
}

function formatFecha(f) {
  if (!f) return "—";
  return f.split("-").reverse().join("/");
}

function estadoLabel(e) {
  const map = {
    habilitado: "Habilitado", pendiente: "Pendiente", rechazado: "Rechazado",
    inactivo: "Inactivo", baja_solicitada: "Baja solicitada",
    reactivacion_solicitada: "Reactivación",
  };
  return map[e] || e || "—";
}

// Los nombres los escriben los clubes y los jugadores (links públicos): se muestran como
// texto, nunca como código de la página.
function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

// Vista previa del reporte. Tiene el mismo aspecto que el PDF (reportePDF.js), con el
// encabezado una sola vez arriba. Lo que se imprime y se descarga es siempre el PDF.
export function generarReporteHTML({ jugadores, clubes, torneoNombre, temporada, clubFiltroId, logoBase64 = null }) {
  const esPorClub = !!clubFiltroId;
  const clubData = esPorClub ? clubes.find(c => c.uid === clubFiltroId) : null;
  const fecha = new Date().toLocaleDateString("es-AR", { day:"2-digit", month:"2-digit", year:"numeric" });
  const categorias = [...new Set(jugadores.map(j => j.categoria).filter(Boolean))].sort();

  function celdaClub(uid) {
    const club = clubes.find(c => c.uid === uid);
    const logo = club?.logoUrl ? urlVisualizacion(club.logoUrl, 60) : "";
    return `<td>${logo ? `<img class="escudo" src="${esc(logo)}" alt="" onerror="this.style.display='none'">` : ""}${esc(club?.nombre || "—")}</td>`;
  }

  const encabezado = `<header class="${esPorClub ? "por-club" : ""}">
    <div class="lado">${esPorClub && logoBase64 ? `<img class="logo" src="${esc(logoBase64)}" alt="">` : ""}</div>
    <div class="centro">${esPorClub
      ? `<div class="chico">${esc(torneoNombre)}</div><h1>${esc(clubData?.nombre)}</h1>`
      : `<h1>${esc(torneoNombre)}</h1>${temporada ? `<div class="chico">${esc(temporada)}</div>` : ""}`}</div>
    <div class="lado fecha">${fecha}</div>
  </header>`;

  const secciones = categorias.map(cat => {
    const jsCat = jugadores
      .filter(j => j.categoria === cat)
      .sort((a, b) => (a.apellido || "").localeCompare(b.apellido || ""));
    const filas = jsCat.map((j, i) => `<tr>
      <td class="num">${i + 1}</td>
      <td class="nombre"><strong>${esc(j.apellido)}</strong>, ${esc(j.nombre)}</td>
      <td>${esc(j.dni || "—")}</td>
      <td>${esc(formatFecha(j.fechaNacimiento))}</td>
      ${esPorClub ? "" : celdaClub(j.clubId)}
      <td><span class="badge estado-${esc(j.estado)}">${esc(estadoLabel(j.estado))}</span></td>
    </tr>`).join("");
    return `<section>
      <div class="categoria"><span>${esc(cat.toUpperCase())}</span><span class="cant">${jsCat.length} ${jsCat.length === 1 ? "inscripto" : "inscriptos"}</span></div>
      <div class="tabla"><table>
        <colgroup>${(esPorClub ? [7, 44, 17, 16, 16] : [7, 32, 15, 14, 18, 14]).map(a => `<col style="width:${a}%">`).join("")}</colgroup>
        <thead><tr><th class="num">N°</th><th>Apellido y Nombre</th><th>DNI</th><th>Fecha Nac.</th>${esPorClub ? "" : "<th>Club</th>"}<th>Estado</th></tr></thead>
        <tbody>${filas}</tbody>
      </table></div>
    </section>`;
  }).join("");

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reporte — ${esc(torneoNombre)}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; margin: 0 auto; padding: 24px 40px 40px; max-width: 860px; color: #1a2f4a; }
  header { display: grid; grid-template-columns: 90px 1fr 90px; align-items: center; gap: 12px; padding-bottom: 12px; border-bottom: 2px solid #1a2f4a; }
  header.por-club { border-bottom: 4px solid #c9a84c; }
  header.por-club + * { border-top: 2px solid #1a2f4a; margin-top: 4px; padding-top: 14px; }
  h1 { font-size: 24px; margin: 4px 0; overflow-wrap: anywhere; }
  .centro { text-align: center; }
  .chico { font-size: 15px; color: #777; }
  .lado { min-width: 0; }
  .logo { display: block; max-width: 76px; max-height: 76px; object-fit: contain; }
  .fecha { text-align: right; font-size: 12px; color: #777; align-self: start; }
  section { margin-top: 20px; }
  .categoria { display: flex; justify-content: space-between; align-items: center; background: #1a2f4a; color: white; border-bottom: 3px solid #c9a84c; border-radius: 3px 3px 0 0; padding: 6px 12px; font-weight: bold; font-size: 15px; }
  .cant { font-size: 12px; font-weight: normal; }
  .tabla { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 13px; margin-top: 6px; }
  th { background: #2e4f6a; color: white; padding: 7px 8px; text-align: left; }
  td { padding: 6px 8px; border: 1px solid #e6ddd0; overflow-wrap: anywhere; }
  .num { text-align: center; }
  .nombre { text-transform: uppercase; }
  tbody tr:nth-child(even) { background: #f7f3ee; }
  .vacio { padding: 2rem; color: #666; text-align: center; }
  .escudo { width: 15px; height: 15px; object-fit: contain; vertical-align: middle; margin-right: 4px; }
  .badge { display: inline-block; padding: 2px 7px; border-radius: 3px; font-size: 11px; font-weight: 700; }
  .estado-habilitado { background: #e8f5ee; color: #1a6e4a; }
  .estado-pendiente { background: #fff8e1; color: #b8860b; }
  .estado-rechazado { background: #fdecea; color: #c0392b; }
  .estado-inactivo { background: #f0f0f0; color: #555; }
  .estado-baja_solicitada { background: #f5f0e8; color: #6b7f8b; }
  .estado-reactivacion_solicitada { background: #e8f0ff; color: #2563eb; }
  @media (max-width: 600px) {
    body { padding: 14px 12px 24px; }
    header { grid-template-columns: 52px 1fr 62px; gap: 6px; }
    h1 { font-size: 18px; }
    .chico { font-size: 13px; }
    .fecha { font-size: 11px; }
    .logo { max-width: 52px; max-height: 52px; }
    table { min-width: 560px; }
  }
</style>
</head>
<body>
${encabezado}
<main>${secciones || `<p class="vacio">No hay jugadores para los filtros seleccionados.</p>`}</main>
</body>
</html>`;
}
