// Orden de las categorías: primero las de jugadores (años de mayor a menor, después
// PRIMERA, RESERVA, TERCERA... y el resto alfabético) y al final los directivos.
const ORDEN_DIVISIONES = ["PRIMERA", "RESERVA", "TERCERA", "CUARTA", "QUINTA", "SEXTA", "SEPTIMA", "OCTAVA", "NOVENA"];

function claveOrden(c) {
  const nombre = (c.nombre || "").toUpperCase();
  const grupo = c.tipo === "directivo" ? 2 : /^\d{4}$/.test(nombre) ? 0 : 1;
  if (grupo === 0) return [0, -Number(nombre), ""];
  const pos = ORDEN_DIVISIONES.indexOf(nombre);
  return [grupo, pos === -1 ? 99 : pos, nombre];
}

// Recibe objetos { nombre, tipo }
export function ordenarCategorias(lista) {
  return [...lista].sort((a, b) => {
    const ka = claveOrden(a), kb = claveOrden(b);
    return ka[0] - kb[0] || ka[1] - kb[1] || ka[2].localeCompare(kb[2]);
  });
}

// Igual, para una lista de nombres sueltos
export function ordenarNombresCategorias(nombres, categorias = []) {
  return ordenarCategorias(nombres.map(n => ({ nombre: n, tipo: categorias.find(c => c.nombre === n)?.tipo })))
    .map(c => c.nombre);
}

// Sugiere la categoría según el año de nacimiento, con los años que tiene cargados el torneo.
// Solo devuelve una si hay exactamente una categoría de jugadores que coincide.
export function sugerirCategoria(fechaNacimiento, torneo, categorias) {
  const anio = parseInt((fechaNacimiento || "").slice(0, 4));
  if (!anio) return "";
  const coinciden = categorias.filter(c => {
    if (c.tipo === "directivo") return false;
    const item = (torneo?.categorias || []).find(x => typeof x === "object" && x.id === c.id);
    const desde = parseInt(item?.anioNacDesde), hasta = parseInt(item?.anioNacHasta);
    if (!desde && !hasta) return false;
    const min = Math.min(desde || hasta, hasta || desde), max = Math.max(desde || hasta, hasta || desde);
    return anio >= min && anio <= max;
  });
  return coinciden.length === 1 ? coinciden[0].nombre : "";
}
