// Datos del carnet de un jugador.
//
// Un carnet dura dos temporadas y vence el 31/12 del año que figura en el torneo
// donde se hizo ("Carnets vencen el 31/12 de"). Si el jugador pasa a otra edición,
// su ficha nueva guarda el número y el vencimiento del carnet original, así el QR
// impreso sigue siendo el mismo.

// Número del carnet: el que lleva el QR. Es el de la primera ficha del jugador.
export function numeroCarnet(j) {
  return j?.carnetId || j?.id || "";
}

// Año de vencimiento del carnet (texto de 4 dígitos) o "" si no está cargado.
export function anioVencimientoCarnet(j, torneo) {
  const anio = j?.carnetVenceAnio || torneo?.carnetVenceAnio || "";
  return /^\d{4}$/.test(String(anio)) ? String(anio) : "";
}

// "31/12/2028", o "" si el torneo no tiene cargado el vencimiento.
export function textoVencimientoCarnet(j, torneo) {
  const anio = anioVencimientoCarnet(j, torneo);
  return anio ? `31/12/${anio}` : "";
}

// ¿El carnet ya venció? (después del 31/12 del año de vencimiento)
export function carnetVencido(j, torneo, hoy = new Date()) {
  const anio = anioVencimientoCarnet(j, torneo);
  return anio ? hoy.getFullYear() > parseInt(anio) : false;
}

// Dirección de verificación que lleva el QR del carnet
export function urlVerificacion(j) {
  return `${window.location.origin}/verificar/${numeroCarnet(j)}`;
}
