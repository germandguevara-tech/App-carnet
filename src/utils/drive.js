const APPS_SCRIPT_URL = import.meta.env.VITE_APPS_SCRIPT_URL;

// Accepts a dataURL string (from ImageCropper) or a File/Blob object.
export async function subirFotoADrive({ archivo, nombreArchivo, torneoNombre, clubNombre }) {
  if (typeof archivo === "string") {
    const [header, base64] = archivo.split(",");
    const mimeType = header.match(/data:([^;]+)/)?.[1] || "image/jpeg";
    const response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({ torneoNombre, clubNombre, nombreArchivo, base64, mimeType })
    });
    const data = await response.json();
    if (data.ok) return { url: data.url, id: data.id };
    throw new Error(data.error);
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const base64 = e.target.result.split(",")[1];
        const mimeType = archivo.type;
        const response = await fetch(APPS_SCRIPT_URL, {
          method: "POST",
          body: JSON.stringify({ torneoNombre, clubNombre, nombreArchivo, base64, mimeType })
        });
        const data = await response.json();
        if (data.ok) resolve({ url: data.url, id: data.id });
        else reject(new Error(data.error));
      } catch(err) { reject(err); }
    };
    reader.readAsDataURL(archivo);
  });
}

export async function renombrarArchivoEnDrive({ torneoNombre, clubNombre, nombreActual, nombreNuevo }) {
  if (nombreActual === nombreNuevo) return { ok: true };
  const response = await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    body: JSON.stringify({ action: "renombrar", torneoNombre, clubNombre, nombreActual, nombreNuevo })
  });
  return response.json();
}

// ID de un archivo de Drive a partir de su link (…/d/ID/… o …?id=ID)
export function idDeUrlDrive(url) {
  if (!url) return "";
  return url.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] || url.match(/[?&]id=([a-zA-Z0-9_-]+)/)?.[1] || "";
}

// Manda a la papelera de Drive los archivos indicados (por ID). No interrumpe si falla.
export async function eliminarArchivosDeDrive(ids) {
  const lista = (ids || []).filter(Boolean);
  if (lista.length === 0) return;
  try {
    await fetch(APPS_SCRIPT_URL, { method: "POST", body: JSON.stringify({ action: "eliminar", fileIds: lista }) });
  } catch (err) {
    console.error("No se pudieron eliminar archivos de Drive:", err);
  }
}

// Renombra una carpeta de App-Carnet. Devuelve { ok, error, sinCarpeta }.
// Sin torneoNombre: carpeta de torneo. Con torneoNombre: carpeta de club dentro de ese torneo.
export async function renombrarCarpetaEnDrive({ torneoNombre = "", nombreActual, nombreNuevo }) {
  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({ action: "renombrarCarpeta", torneoNombre, nombreActual, nombreNuevo })
    });
    return await response.json();
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Renombra un archivo de Drive por su ID. Devuelve { ok, error }.
export async function renombrarArchivoPorId(fileId, nombreNuevo) {
  const response = await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    body: JSON.stringify({ action: "renombrarPorId", fileId, nombreNuevo })
  });
  return response.json();
}

// Nombres de los 3 archivos de un jugador en el formato actual
export function nombresArchivosJugador({ apellido, nombre, dni, categoria }) {
  return {
    carnet: generarNombreCarnet(apellido, nombre, categoria, dni),
    dniFrente: generarNombreDniFrente(apellido, nombre, dni, categoria),
    dniDorso: generarNombreDniDorso(apellido, nombre, dni, categoria),
  };
}

// Nombres con los que están guardados los archivos de un jugador: los que se
// guardaron al subirlos o, para jugadores anteriores a este cambio, el formato viejo.
export function nombresArchivosGuardados(j) {
  return {
    carnet: j.nombresArchivos?.carnet || generarNombreCarnet(j.apellido, j.nombre, j.categoria, j.dni),
    dniFrente: j.nombresArchivos?.dniFrente || generarNombreDniFrente(j.apellido, j.nombre, j.dni),
    dniDorso: j.nombresArchivos?.dniDorso || generarNombreDniDorso(j.apellido, j.nombre, j.dni),
  };
}

// Sube las 3 fotos de una inscripción. Si alguna falla, manda a la papelera
// las que ya se habían subido y vuelve a lanzar el error.
// Devuelve { urls: { carnet, dniFrente, dniDorso }, nombresArchivos }.
export async function subirFotosJugador({ fotos, apellido, nombre, dni, categoria, torneoNombre, clubNombre, onProgreso }) {
  const nombresArchivos = nombresArchivosJugador({ apellido, nombre, dni, categoria });
  const urls = { carnet: "", dniFrente: "", dniDorso: "" };
  const subir = async clave => {
    if (!fotos[clave]) return;
    const r = await subirFotoADrive({ archivo: fotos[clave], nombreArchivo: nombresArchivos[clave], torneoNombre, clubNombre });
    urls[clave] = r.url;
  };
  try {
    // Primero la foto carnet sola: si es la primera inscripción del club en el
    // torneo, el script crea las carpetas. Subir todo a la vez podría crearlas repetidas.
    onProgreso?.("Subiendo foto carnet...");
    await subir("carnet");
    // Después las dos fotos del DNI al mismo tiempo
    onProgreso?.("Subiendo fotos del DNI...");
    const resultados = await Promise.allSettled([subir("dniFrente"), subir("dniDorso")]);
    const fallo = resultados.find(r => r.status === "rejected");
    if (fallo) throw fallo.reason;
  } catch (err) {
    await eliminarArchivosDeDrive(Object.values(urls).map(idDeUrlDrive));
    throw err;
  }
  return { urls, nombresArchivos };
}

// Al reinscribir un jugador con fotos nuevas, manda a la papelera de Drive
// las fotos viejas que no fueron reemplazadas (por ejemplo, la foto carnet
// con la categoría equivocada). No toca las fotos de jugadores transferidos
// de otra edición, porque esas fotos también las usa la edición anterior.
// Si falla, no interrumpe la inscripción.
export async function limpiarFotosViejas(viejo, urlsNuevas) {
  if (!viejo || viejo.carpetaDrive) return;
  const nuevas = urlsNuevas.map(idDeUrlDrive);
  const ids = [viejo.fotoCarnetUrl, viejo.fotoDniFrente, viejo.fotoDniDorso]
    .map(idDeUrlDrive)
    .filter(id => id && !nuevas.includes(id));
  await eliminarArchivosDeDrive(ids);
}

// Carpeta de Drive donde están las fotos del jugador: { torneoNombre, clubNombre }.
// Los jugadores transferidos de una edición anterior guardan su carpeta original
// en j.carpetaDrive; el resto usa el torneo y el club actuales.
export function carpetaDriveDe(j, torneos, clubes) {
  if (j.carpetaDrive?.torneoNombre && j.carpetaDrive?.clubNombre) {
    return { torneoNombre: j.carpetaDrive.torneoNombre.trim(), clubNombre: j.carpetaDrive.clubNombre.trim() };
  }
  return {
    torneoNombre: (torneos.find(t => t.id === j.torneoId)?.nombre || "").trim(),
    clubNombre: (clubes.find(c => c.uid === j.clubId)?.nombre || "").trim(),
  };
}

export function generarNombreCarnet(apellido, nombre, categoria, dni) {
  const nombreLimpio = `${categoria}-${apellido} ${nombre}-${dni}`
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z0-9\s\-]/g, "")
    .trim();
  return `${nombreLimpio}.jpg`;
}

// La categoría va en el nombre del DNI para que la misma persona inscripta en
// dos categorías del mismo club (ej. TECNICO y DEL. GENERAL) no pise sus fotos.
// Sin categoría se genera el formato anterior (archivos subidos antes del cambio).
export function generarNombreDniFrente(apellido, nombre, dni, categoria = "") {
  const nombreLimpio = `DNI-F-${categoria ? categoria + "-" : ""}${apellido} ${nombre}-${dni}`
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z0-9\s\-]/g, "")
    .trim();
  return `${nombreLimpio}.jpg`;
}

export function generarNombreDniDorso(apellido, nombre, dni, categoria = "") {
  const nombreLimpio = `DNI-D-${categoria ? categoria + "-" : ""}${apellido} ${nombre}-${dni}`
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z0-9\s\-]/g, "")
    .trim();
  return `${nombreLimpio}.jpg`;
}

export function urlVisualizacion(urlDrive, tamaño = 100) {
  if (!urlDrive) return "";
  const match = urlDrive.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (match) {
    return `https://drive.google.com/thumbnail?id=${match[0].split("/d/")[1]}&sz=w${tamaño}`;
  }
  const match2 = urlDrive.match(/id=([a-zA-Z0-9_-]+)/);
  if (match2) {
    return `https://drive.google.com/thumbnail?id=${match2[1]}&sz=w${tamaño}`;
  }
  return urlDrive;
}
