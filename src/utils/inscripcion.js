import { db } from "../firebase";
import { collection, getDocs, getDoc, doc, query, where } from "firebase/firestore";

export const MSJ_OTRO_CLUB = "Este jugador ya está inscripto en otro club";
export const MSJ_SIN_PASES = "Este jugador estuvo inscripto en otro club y este torneo no permite pases";

// ¿La categoría (por nombre) permite pases en este torneo?
export function categoriaPermitePases(torneo, categorias, categoriaNombre) {
  if (torneo?.noPermitirPases !== true) return true;
  const catId = categorias.find(c => c.nombre === categoriaNombre)?.id;
  const item = (torneo.categorias || []).find(c => typeof c === "object" && c.id === catId);
  return item?.permitePases === true;
}

// Años de nacimiento permitidos en una categoría del torneo (item = { anioNacDesde, anioNacHasta }).
// Devuelve null si no tiene años cargados. Si tiene uno solo, el otro extremo queda abierto.
export function rangoDeAnios(item) {
  const desde = parseInt(item?.anioNacDesde) || null, hasta = parseInt(item?.anioNacHasta) || null;
  if (!desde && !hasta) return null;
  return desde && hasta && desde > hasta ? { desde: hasta, hasta: desde } : { desde, hasta };
}

export function fueraDeRango(rango, fechaNacimiento) {
  const anio = parseInt(String(fechaNacimiento || "").slice(0, 4));
  if (!rango || !anio) return false;
  return (rango.desde !== null && anio < rango.desde) || (rango.hasta !== null && anio > rango.hasta);
}

// Revisa el año de nacimiento, si el torneo tiene prendida la opción "controlarAnios".
// Vale para todas las categorías (también técnicos y delegados) que tengan años cargados.
// Devuelve null si puede, o el mensaje de error si no.
export function verificarAnio({ torneo, categorias, categoriaNombre, fechaNacimiento }) {
  if (torneo?.controlarAnios !== true) return null;
  const catId = categorias.find(c => c.nombre === categoriaNombre)?.id;
  const rango = rangoDeAnios((torneo.categorias || []).find(c => typeof c === "object" && c.id === catId));
  if (!fueraDeRango(rango, fechaNacimiento)) return null;
  const { desde, hasta } = rango;
  const permitidos = !hasta ? `desde ${desde}` : !desde ? `hasta ${hasta}` : desde === hasta ? `en ${desde}` : `entre ${desde} y ${hasta}`;
  return `Nació en ${String(fechaNacimiento).slice(0, 4)} y la categoría ${categoriaNombre} es para nacidos ${permitidos}`;
}

// Revisa si el DNI puede inscribirse en este club según las reglas del torneo.
// Devuelve null si puede, o el mensaje de error si no.
// - torneo: datos del torneo (permitirVariosClubes, noPermitirPases, categorias)
// - categorias: categorías del torneo con { id, nombre, tipo }
// Solo aplica a categorías de tipo "jugador" (delegados y técnicos quedan afuera).
export async function verificarOtroClub({ dni, torneo, torneoId, clubId, categorias, categoriaNombre, excluirId }) {
  if (!dni || !torneoId || torneo?.permitirVariosClubes === true) return null;
  const tipoNuevo = categorias.find(c => c.nombre === categoriaNombre)?.tipo || "jugador";
  if (tipoNuevo !== "jugador") return null;

  const snap = await getDocs(query(
    collection(db, "jugadores_carnet"),
    where("dni", "==", dni),
    where("torneoId", "==", torneoId)
  ));
  const enOtrosClubes = snap.docs
    .filter(d => d.id !== excluirId)
    .map(d => d.data())
    .filter(j => j.clubId !== clubId && j.estado !== "rechazado")
    .filter(j => (categorias.find(c => c.nombre === j.categoria)?.tipo || "jugador") === "jugador");

  if (enOtrosClubes.some(j => j.estado !== "inactivo")) return MSJ_OTRO_CLUB;
  if (enOtrosClubes.length > 0 && !categoriaPermitePases(torneo, categorias, categoriaNombre)) return MSJ_SIN_PASES;
  return null;
}

// Devuelve la lista de nombres de categorías que ya tienen el cupo completo
// para este club (para marcarlas en el desplegable).
export async function categoriasConCupoCompleto({ torneo, torneoId, clubId, categorias, excluirId }) {
  const conMax = categorias
    .map(c => {
      const item = (torneo?.categorias || []).find(x => typeof x === "object" && x.id === c.id);
      return { nombre: c.nombre, max: parseInt(item?.maxJugadores) };
    })
    .filter(c => c.max > 0);
  if (!torneoId || !clubId || conMax.length === 0) return [];

  const snap = await getDocs(query(
    collection(db, "jugadores_carnet"),
    where("clubId", "==", clubId),
    where("torneoId", "==", torneoId)
  ));
  const ocupados = {};
  snap.docs.forEach(d => {
    if (d.id === excluirId) return;
    const j = d.data();
    if (["rechazado", "inactivo"].includes(j.estado)) return;
    ocupados[j.categoria] = (ocupados[j.categoria] || 0) + 1;
  });
  return conMax.filter(c => (ocupados[c.nombre] || 0) >= c.max).map(c => c.nombre);
}

// Revisa el cupo máximo de jugadores de la categoría para este club.
// Cuentan todas las inscripciones salvo las rechazadas e inactivas.
// Devuelve null si hay lugar, o el mensaje de error si el cupo está completo.
export async function verificarCupo({ torneo, torneoId, clubId, categorias, categoriaNombre, excluirId }) {
  const catId = categorias.find(c => c.nombre === categoriaNombre)?.id;
  const item = (torneo?.categorias || []).find(c => typeof c === "object" && c.id === catId);
  const max = parseInt(item?.maxJugadores);
  if (!max || max <= 0) return null;

  const snap = await getDocs(query(
    collection(db, "jugadores_carnet"),
    where("clubId", "==", clubId),
    where("torneoId", "==", torneoId)
  ));
  const ocupados = snap.docs.filter(d => {
    if (d.id === excluirId) return false;
    const j = d.data();
    return j.categoria === categoriaNombre && !["rechazado", "inactivo"].includes(j.estado);
  }).length;

  if (ocupados >= max) return `El cupo de la categoría ${categoriaNombre} ya está completo (máximo ${max})`;
  return null;
}

// Corre todas las reglas (año de nacimiento, otro club / pases y cupo) y devuelve la lista de avisos.
// Lista vacía = puede inscribirse.
export async function verificarReglas(args) {
  const errores = [];
  const anio = verificarAnio(args);
  if (anio) errores.push(anio);
  const otroClub = await verificarOtroClub(args);
  if (otroClub) errores.push(otroClub);
  const cupo = await verificarCupo(args);
  if (cupo) errores.push(cupo);
  return errores;
}

// Igual que verificarReglas, pero carga el torneo y las categorías a partir del jugador.
// Se usa al pedir una reactivación desde la app del club.
export async function verificarReactivacion(jugador) {
  const torneoSnap = await getDoc(doc(db, "torneos_carnet", jugador.torneoId));
  if (!torneoSnap.exists()) return [];
  const snapCats = await getDocs(collection(db, "categorias_carnet"));
  const categorias = snapCats.docs.map(d => ({ id:d.id, ...d.data() }));
  return verificarReglas({
    dni: jugador.dni, torneo: torneoSnap.data(), torneoId: jugador.torneoId, clubId: jugador.clubId,
    categorias, categoriaNombre: jugador.categoria, fechaNacimiento: jugador.fechaNacimiento, excluirId: jugador.id,
  });
}
