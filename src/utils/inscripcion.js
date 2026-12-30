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

// ---------- Inscripción de mitad de año ----------
// El torneo tiene la fecha desde la que cuentan (fechaIncorporaciones), cuántas puede hacer cada
// club por categoría (maxIncorporaciones; una categoría puede tener el suyo) y los lugares extra
// que da el admin (incorporacionesExtra[clubId][categoriaId]). Sin fecha, no se controla nada.

// Momento desde el que cuentan (hora de Argentina), o null si el torneo no tiene fecha
export function inicioIncorporaciones(torneo) {
  const fecha = torneo?.fechaIncorporaciones;
  return /^\d{4}-\d{2}-\d{2}$/.test(fecha || "") ? new Date(`${fecha}T00:00:00-03:00`) : null;
}

export function mitadDeAnioActiva(torneo) {
  const inicio = inicioIncorporaciones(torneo);
  return inicio !== null && Date.now() >= inicio.getTime();
}

const enMs = f => (f?.toDate ? f.toDate() : new Date(f || 0)).getTime();

// ¿Esta ficha ocupa una incorporación? Los rechazados no; las bajas sí, porque no la devuelven.
// El que vuelve la ocupa desde que pide la reactivación (al aprobarla se anota incorporadoEn).
export function esIncorporacion(j, torneo) {
  const inicio = inicioIncorporaciones(torneo);
  if (!inicio || j.estado === "rechazado") return false;
  if (j.estado === "reactivacion_solicitada" && mitadDeAnioActiva(torneo)) return true;
  return Math.max(enMs(j.creadoEn), enMs(j.incorporadoEn)) >= inicio.getTime();
}

// Cuántas puede hacer el club en la categoría, o null si no tiene límite.
// El número general vale solo para jugadores; técnicos y delegados, si se les pone uno propio.
export function maxIncorporaciones(torneo, categoria, clubId) {
  const item = (torneo?.categorias || []).find(c => typeof c === "object" && c.id === categoria?.id);
  const propio = parseInt(item?.maxIncorporaciones);
  const max = propio >= 0 ? propio : (categoria?.tipo || "jugador") === "jugador" ? parseInt(torneo?.maxIncorporaciones) : NaN;
  if (!(max >= 0)) return null;
  return max + (parseInt(torneo?.incorporacionesExtra?.[clubId]?.[categoria.id]) || 0);
}

// Uso por categoría: [{ id, nombre, max, usadas }], solo de las que tienen límite.
// jugadores: fichas del club en el torneo. No cuenta la ficha excluirId ni las del mismo DNI
// (si el jugador ya ocupaba un lugar, sigue siendo el mismo).
export function usoIncorporaciones({ torneo, categorias, clubId, jugadores, excluirId, dni }) {
  if (!mitadDeAnioActiva(torneo)) return [];
  const cuentan = jugadores.filter(j => (!excluirId || j.id !== excluirId) && (!dni || j.dni !== dni) && esIncorporacion(j, torneo));
  return categorias
    .map(c => ({ id: c.id, nombre: c.nombre, max: maxIncorporaciones(torneo, c, clubId), usadas: cuentan.filter(j => j.categoria === c.nombre).length }))
    .filter(c => c.max !== null);
}

// Revisa si al club le quedan incorporaciones en la categoría. Devuelve null o el mensaje de error.
// - fichaActual: al corregir datos de una ficha que no es incorporación, no se controla.
// - paraElClub: el mensaje le habla al club ("Ya usaste..."); si no, "El club ya usó...".
export async function verificarIncorporaciones({ dni, torneo, torneoId, clubId, categorias, categoriaNombre, excluirId, fichaActual, paraElClub }) {
  if (!mitadDeAnioActiva(torneo) || (fichaActual && !esIncorporacion(fichaActual, torneo))) return null;
  const categoria = categorias.find(c => c.nombre === categoriaNombre);
  if (!categoria || maxIncorporaciones(torneo, categoria, clubId) === null) return null;
  const jugadores = await jugadoresDelClub(clubId, torneoId);
  const [{ nombre, max, usadas }] = usoIncorporaciones({ torneo, categorias: [categoria], clubId, jugadores, excluirId, dni });
  if (usadas < max) return null;
  if (max === 0) return `La categoría ${nombre} no permite incorporaciones a mitad de año`;
  return `${paraElClub ? "Ya usaste" : "El club ya usó"} ${max === 1 ? "la única incorporación" : `las ${max} incorporaciones`} de la categoría ${nombre}`;
}

export async function jugadoresDelClub(clubId, torneoId) {
  const snap = await getDocs(query(collection(db, "jugadores_carnet"), where("clubId", "==", clubId), where("torneoId", "==", torneoId)));
  return snap.docs.map(d => ({ id:d.id, ...d.data() }));
}

// Corre todas las reglas (año de nacimiento, otro club / pases, cupo e incorporaciones de mitad de año)
// y devuelve la lista de avisos. Lista vacía = puede inscribirse.
export async function verificarReglas(args) {
  const errores = [];
  const anio = verificarAnio(args);
  if (anio) errores.push(anio);
  const otroClub = await verificarOtroClub(args);
  if (otroClub) errores.push(otroClub);
  const cupo = await verificarCupo(args);
  if (cupo) errores.push(cupo);
  const incorporaciones = await verificarIncorporaciones(args);
  if (incorporaciones) errores.push(incorporaciones);
  return errores;
}

// Igual que verificarReglas, pero carga el torneo y las categorías a partir del jugador.
// Se usa al pedir una reactivación desde la app del club.
export async function verificarReactivacion(jugador, paraElClub = true) {
  const torneoSnap = await getDoc(doc(db, "torneos_carnet", jugador.torneoId));
  if (!torneoSnap.exists()) return [];
  const snapCats = await getDocs(collection(db, "categorias_carnet"));
  const categorias = snapCats.docs.map(d => ({ id:d.id, ...d.data() }));
  return verificarReglas({
    dni: jugador.dni, torneo: torneoSnap.data(), torneoId: jugador.torneoId, clubId: jugador.clubId,
    categorias, categoriaNombre: jugador.categoria, fechaNacimiento: jugador.fechaNacimiento, excluirId: jugador.id, paraElClub,
  });
}
