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

export function generarNombreDniFrente(apellido, nombre, dni) {
  const nombreLimpio = `DNI-F-${apellido} ${nombre}-${dni}`
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z0-9\s\-]/g, "")
    .trim();
  return `${nombreLimpio}.jpg`;
}

export function generarNombreDniDorso(apellido, nombre, dni) {
  const nombreLimpio = `DNI-D-${apellido} ${nombre}-${dni}`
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
