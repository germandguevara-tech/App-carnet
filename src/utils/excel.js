import * as XLSX from "xlsx";
import { urlVerificacion } from "./carnet";

export function descargarExcel(jugadores, nombreArchivo) {
  const datos = jugadores.map(j => ({
    "Apellido y Nombre": `${j.apellido || ""} ${j.nombre || ""}`.trim().toUpperCase(),
    "DNI": j.dni || "",
    "Fecha Nacimiento": j.fechaNacimiento ? j.fechaNacimiento.split("-").reverse().join("/") : "",
    "Categoría": j.categoria || "",
    "Club": j.clubNombre || "",
    "Torneo": j.torneoNombre || "",
    "Estado": j.estado || "",
    "Fecha Inscripción": j.creadoEn?.toDate ? j.creadoEn.toDate().toLocaleDateString("es-AR") : "",
    "Ruta Foto Carnet": j.rutaCarnet || "",
    "Ruta DNI Frente": j.rutaDniFrente || "",
    "Ruta DNI Dorso": j.rutaDniDorso || "",
    "URL Carnet (Drive)": j.fotoCarnetUrl || "",
    // La misma dirección que lleva el QR del carnet digital: CorelDRAW arma el QR
    // del carnet físico con esta columna en la fusión de impresión
    // Usa el número del carnet: si el jugador viene de una edición anterior,
    // es el mismo QR que ya tiene impreso
    "URL Verificación (QR)": urlVerificacion(j),
    "Vence": j.venceCarnet || "",
    // Los links de las fotos del DNI no van: son privados y el Excel circula
  }));

  const ws = XLSX.utils.json_to_sheet(datos);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Inscriptos");

  const colWidths = [
    { wch:30 }, { wch:12 }, { wch:16 },
    { wch:12 }, { wch:25 }, { wch:25 }, { wch:14 },
    { wch:16 }, { wch:60 }, { wch:60 }, { wch:60 },
    { wch:50 }, { wch:60 }, { wch:12 }
  ];
  ws["!cols"] = colWidths;

  XLSX.writeFile(wb, `${nombreArchivo}.xlsx`);
}
