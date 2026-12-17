// Arma la descripción de un cambio en la ficha de un jugador (lo usa registrarHistorialJugador).

const ETIQUETA_ESTADO = {
  pendiente: "Pendiente", habilitado: "Habilitado", rechazado: "Rechazado",
  baja_solicitada: "Baja solicitada", inactivo: "Inactivo", reactivacion_solicitada: "Reactivación solicitada",
};
const etiquetaEstado = e => ETIQUETA_ESTADO[e] || e || "—";

const CAMPOS_DATOS = [
  ["apellido", "Apellido"], ["nombre", "Nombre"], ["dni", "DNI"],
  ["fechaNacimiento", "Fecha de nacimiento"], ["categoria", "Categoría"],
];
const CAMPOS_FOTOS = [["fotoCarnetUrl", "foto carnet"], ["fotoDniFrente", "foto DNI frente"], ["fotoDniDorso", "foto DNI dorso"]];

// Qué cambió entre la ficha anterior (a) y la nueva (b). Devuelve { tipo, detalle[] } o null.
function describirCambio(a, b) {
  if (!a && b) {
    const detalle = [`Categoría ${b.categoria || "—"}`, `Estado: ${etiquetaEstado(b.estado)}`];
    return { tipo: b.transferidoDe ? "Pasó a una nueva edición" : "Inscripción", detalle };
  }
  if (a && !b) return { tipo: "Ficha eliminada", detalle: [`Estado que tenía: ${etiquetaEstado(a.estado)}`] };
  const detalle = [];
  let tipo = "Datos modificados";
  if (a.estado !== b.estado) {
    tipo = a.estado === "rechazado" || a.estado === "inactivo" ? (b.estado === "pendiente" ? "Reinscripción" : "Cambio de estado") : "Cambio de estado";
    detalle.push(`${etiquetaEstado(a.estado)} → ${etiquetaEstado(b.estado)}`);
    if (b.estado === "rechazado" && b.motivoRechazo) detalle.push(`Motivo: ${b.motivoRechazo}`);
  } else if (b.estado === "rechazado" && (a.motivoRechazo || "") !== (b.motivoRechazo || "")) {
    detalle.push(`Motivo del rechazo: ${b.motivoRechazo || "—"}`);
  }
  for (const [campo, nombre] of CAMPOS_DATOS) {
    if ((a[campo] || "") !== (b[campo] || "")) detalle.push(`${nombre}: ${a[campo] || "—"} → ${b[campo] || "—"}`);
  }
  const fotos = CAMPOS_FOTOS.filter(([campo]) => (a[campo] || "") !== (b[campo] || "")).map(([, n]) => n);
  if (fotos.length) detalle.push(`Fotos nuevas: ${fotos.join(", ")}`);
  if ((a.clubId || "") !== (b.clubId || "")) detalle.push("Cambió de club");
  if ((a.torneoId || "") !== (b.torneoId || "")) detalle.push("Cambió de torneo");
  return detalle.length ? { tipo, detalle } : null;
}

module.exports = { describirCambio };
