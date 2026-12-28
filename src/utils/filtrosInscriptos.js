import { rangoDeAnios, fueraDeRango, esIncorporacion } from "./inscripcion";

// Pestañas de Inscriptos. "revisar" junta lo que espera una decisión del admin.
export const PESTANIAS = [
  ["revisar", "Para revisar"],
  ["habilitado", "Habilitados"],
  ["rechazado", "Rechazados"],
  ["inactivo", "Inactivos"],
  ["", "Todos"],
];
export const AVISOS = [
  ["duplicado_entre_clubes", "En dos clubes"],
  ["fuera_de_categoria", "Fuera de categoría"],
  ["incorporacion", "Incorporaciones"],
];
export const esAviso = filtro => AVISOS.some(([id]) => id === filtro);
const PARA_REVISAR = ["pendiente", "baja_solicitada", "reactivacion_solicitada"];

const sinAcentos = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Busca por apellido, nombre o DNI (con o sin puntos), en cualquier orden y sin importar los acentos
export function coincideBusqueda(j, busqueda) {
  const palabras = sinAcentos(busqueda).split(/[\s,]+/).filter(Boolean).map(p => /^[\d.]+$/.test(p) ? p.replace(/\./g, "") : p);
  if (palabras.length === 0) return true;
  const ficha = sinAcentos(`${j.apellido} ${j.nombre} ${String(j.dni || "").replace(/\./g, "")}`);
  return palabras.every(p => ficha.includes(p));
}

// Avisos de un torneo: DNIs en más de un club ({ dni: [clubes] }) y fichas fuera de los años de su categoría
export function avisosDelTorneo(lista, torneo, categorias) {
  const porNombre = Object.fromEntries(categorias.map(c => [c.nombre, c]));
  const rangos = {};
  (torneo?.categorias || []).forEach(c => { if (typeof c === "object") rangos[c.id] = rangoDeAnios(c); });
  const fuera = new Set(lista.filter(j => fueraDeRango(rangos[porNombre[j.categoria]?.id], j.fechaNacimiento)).map(j => j.id));

  // No cuentan inactivos ni rechazados, ni directivos (pueden estar en varios clubes), y no
  // aplica si el torneo permite inscribir al mismo jugador en distintos clubes.
  const clubesPorDni = {};
  if (torneo?.permitirVariosClubes !== true) {
    lista
      .filter(j => !["inactivo", "rechazado"].includes(j.estado) && porNombre[j.categoria]?.tipo !== "directivo")
      .forEach(j => { (clubesPorDni[j.dni] ||= new Set()).add(j.clubId); });
  }
  const duplicados = Object.fromEntries(Object.entries(clubesPorDni).filter(([, c]) => c.size > 1).map(([dni, c]) => [dni, [...c]]));
  return { duplicados, fuera };
}

// ¿La ficha entra en la pestaña o el aviso elegido?
export function entraEnFiltro(j, filtro, avisos, torneo) {
  if (!filtro) return true;
  if (filtro === "revisar") return PARA_REVISAR.includes(j.estado);
  if (filtro === "duplicado_entre_clubes") return !!avisos.duplicados[j.dni];
  if (filtro === "fuera_de_categoria") return avisos.fuera.has(j.id);
  if (filtro === "incorporacion") return esIncorporacion(j, torneo);
  return j.estado === filtro;
}
