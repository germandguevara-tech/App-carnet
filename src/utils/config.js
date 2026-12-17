import { db } from "../firebase";
import { doc, getDoc, setDoc } from "firebase/firestore";

// Configuración general de la app (documento config_carnet/general)

export const MOTIVOS_RECHAZO_DEFAULT = [
  "Foto carnet no coincide con el documento",
  "Foto del DNI borrosa o ilegible",
  "Datos no coinciden con el documento",
  "Foto carnet de cuerpo entero (debe ser busto)",
  "Fondo de foto carnet inadecuado",
  "Categoría incorrecta",
  "Foto de foto o credencial",
  "Otro motivo",
];

// Saca espacios y la barra final, para que el Excel no arme rutas con doble barra
export function limpiarRutaBase(ruta) {
  return (ruta || "").trim().replace(/[\\/]+$/, "");
}

export async function cargarConfigGeneral() {
  const snap = await getDoc(doc(db, "config_carnet", "general"));
  const data = snap.exists() ? snap.data() : {};
  const motivos = Array.isArray(data.motivosRechazo) ? data.motivosRechazo.filter(m => (m || "").trim()) : [];
  return {
    rutaBase: limpiarRutaBase(data.rutaBase),
    motivosRechazo: motivos.length > 0 ? motivos : MOTIVOS_RECHAZO_DEFAULT,
  };
}

// Guarda solo los campos indicados, sin borrar el resto de la configuración
export async function guardarConfigGeneral(cambios) {
  await setDoc(doc(db, "config_carnet", "general"), cambios, { merge: true });
}
