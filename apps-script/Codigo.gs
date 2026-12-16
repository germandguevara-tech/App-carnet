// Script de Google Apps Script que usa App-Carnet para guardar fotos en Drive.
// Esta es una copia: el script real vive en script.google.com.
// Después de cambiar algo acá, pegalo allá y publicá una versión nueva
// (Implementar → Administrar implementaciones → editar → Nueva versión).

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);

    if (data.action === "leerDNI") {
      return leerCodigoDNI(data.base64, data.mimeType);
    }
    if (data.action === "obtenerImagenBase64") {
      const resultado = obtenerImagenBase64(data.fileId);
      return respuestaJSON(resultado);
    }
    if (data.action === "renombrar") {
      return renombrarArchivo(data.torneoNombre, data.clubNombre, data.nombreActual, data.nombreNuevo);
    }
    if (data.action === "renombrarPorId") {
      return respuestaJSON(renombrarPorId(data.fileId, data.nombreNuevo));
    }
    if (data.action === "eliminar") {
      return respuestaJSON(eliminarArchivos(data.fileIds));
    }
    if (data.action === "renombrarCarpeta") {
      return respuestaJSON(renombrarCarpeta(data.torneoNombre, data.nombreActual, data.nombreNuevo));
    }
    if (data.action) {
      return respuestaJSON({ ok: false, error: "Acción desconocida: " + data.action });
    }

    const { torneoNombre, clubNombre, nombreArchivo, base64, mimeType } = data;
    // clubNombre puede venir vacío: los logos se guardan directo en App-Carnet/Logos
    if (!torneoNombre || !nombreArchivo || !base64) {
      return respuestaJSON({ ok: false, error: "Faltan datos para subir el archivo" });
    }
    const carpetaRaiz = obtenerOCrearCarpeta("App-Carnet", DriveApp.getRootFolder());
    const carpetaTorneo = obtenerOCrearCarpeta(torneoNombre, carpetaRaiz);
    const carpetaClub = clubNombre ? obtenerOCrearCarpeta(clubNombre, carpetaTorneo) : carpetaTorneo;

    const blob = Utilities.newBlob(Utilities.base64Decode(base64), mimeType, nombreArchivo);

    const archivosExistentes = carpetaClub.getFilesByName(nombreArchivo);
    if (archivosExistentes.hasNext()) {
      archivosExistentes.next().setTrashed(true);
    }

    const archivo = carpetaClub.createFile(blob);
    archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    return respuestaJSON({ ok: true, url: archivo.getUrl(), id: archivo.getId() });

  } catch(err) {
    return respuestaJSON({ ok: false, error: err.message });
  }
}

function respuestaJSON(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ¿El archivo está dentro de la carpeta App-Carnet (en cualquier subcarpeta)?
// Se usa para que el script nunca toque ni entregue archivos de fuera de la app.
function estaEnAppCarnet(archivo) {
  const raices = DriveApp.getRootFolder().getFoldersByName("App-Carnet");
  if (!raices.hasNext()) return false;
  const idRaiz = raices.next().getId();

  const pendientes = [];
  const padres = archivo.getParents();
  while (padres.hasNext()) pendientes.push(padres.next());

  const vistos = {};
  let pasos = 0;
  while (pendientes.length > 0 && pasos < 50) {
    const carpeta = pendientes.pop();
    pasos++;
    const id = carpeta.getId();
    if (id === idRaiz) return true;
    if (vistos[id]) continue;
    vistos[id] = true;
    const arriba = carpeta.getParents();
    while (arriba.hasNext()) pendientes.push(arriba.next());
  }
  return false;
}

// Manda a la papelera los archivos indicados (por ID), solo si están dentro de App-Carnet.
// Drive los borra definitivamente a los 30 días.
function eliminarArchivos(fileIds) {
  const eliminados = [];
  const omitidos = [];
  (fileIds || []).forEach(function(id) {
    try {
      const archivo = DriveApp.getFileById(id);
      if (!estaEnAppCarnet(archivo)) {
        omitidos.push({ id: id, motivo: "fuera de App-Carnet" });
        return;
      }
      archivo.setTrashed(true);
      eliminados.push(id);
    } catch(err) {
      omitidos.push({ id: id, motivo: err.message });
    }
  });
  return { ok: true, eliminados: eliminados, omitidos: omitidos };
}

// Renombra un archivo por su ID (lo usa la app al editar datos de un jugador).
// No depende del nombre actual ni de la carpeta: funciona aunque el archivo
// se haya renombrado o movido a mano, mientras siga dentro de App-Carnet.
function renombrarPorId(fileId, nombreNuevo) {
  try {
    if (!fileId || !nombreNuevo) return { ok: false, error: "Faltan datos para renombrar" };
    const archivo = DriveApp.getFileById(fileId);
    if (!estaEnAppCarnet(archivo)) return { ok: false, error: "Archivo fuera de App-Carnet" };
    if (archivo.isTrashed()) return { ok: false, error: "El archivo está en la papelera: " + archivo.getName() };
    archivo.setName(nombreNuevo);
    return { ok: true, url: archivo.getUrl(), id: archivo.getId() };
  } catch(err) {
    return { ok: false, error: err.message };
  }
}

// Renombrado por nombre (formato anterior). Se mantiene por compatibilidad.
function renombrarArchivo(torneoNombre, clubNombre, nombreActual, nombreNuevo) {
  try {
    const carpetaRaiz = obtenerOCrearCarpeta("App-Carnet", DriveApp.getRootFolder());
    const carpetaTorneo = obtenerOCrearCarpeta(torneoNombre, carpetaRaiz);
    const carpetaClub = obtenerOCrearCarpeta(clubNombre, carpetaTorneo);

    const archivos = carpetaClub.getFilesByName(nombreActual);
    if (!archivos.hasNext()) {
      return respuestaJSON({ ok: false, error: "Archivo no encontrado: " + nombreActual });
    }
    const archivo = archivos.next();

    const existentesNuevo = carpetaClub.getFilesByName(nombreNuevo);
    if (existentesNuevo.hasNext()) {
      existentesNuevo.next().setTrashed(true);
    }

    archivo.setName(nombreNuevo);

    return respuestaJSON({ ok: true, url: archivo.getUrl(), id: archivo.getId() });
  } catch(err) {
    return respuestaJSON({ ok: false, error: err.message });
  }
}

// Renombra una carpeta de App-Carnet (lo usa la app al cambiar el nombre de un club o de un torneo).
// - Carpeta de torneo: sin torneoNombre → App-Carnet/{nombreActual}
// - Carpeta de club:   con torneoNombre → App-Carnet/{torneoNombre}/{nombreActual}
// Si la carpeta todavía no existe (no se subió ninguna foto) no hace nada.
// Si ya hay otra carpeta con el nombre nuevo, no la pisa y devuelve error.
function renombrarCarpeta(torneoNombre, nombreActual, nombreNuevo) {
  try {
    if (!nombreActual || !nombreNuevo) return { ok: false, error: "Faltan datos para renombrar la carpeta" };
    const raices = DriveApp.getRootFolder().getFoldersByName("App-Carnet");
    if (!raices.hasNext()) return { ok: true, sinCarpeta: true };
    let padre = raices.next();
    if (torneoNombre) {
      const torneos = padre.getFoldersByName(torneoNombre);
      if (!torneos.hasNext()) return { ok: true, sinCarpeta: true };
      padre = torneos.next();
    }
    const actuales = padre.getFoldersByName(nombreActual);
    if (!actuales.hasNext()) return { ok: true, sinCarpeta: true };
    const carpeta = actuales.next();
    const existentes = padre.getFoldersByName(nombreNuevo);
    while (existentes.hasNext()) {
      // Drive no distingue mayúsculas al buscar: si es la misma carpeta, se puede renombrar
      if (existentes.next().getId() !== carpeta.getId()) {
        return { ok: false, error: "Ya existe una carpeta llamada \"" + nombreNuevo + "\"" };
      }
    }
    carpeta.setName(nombreNuevo);
    return { ok: true };
  } catch(err) {
    return { ok: false, error: err.message };
  }
}

function leerCodigoDNI(base64, mimeType) {
  try {
    const apiKey = PropertiesService.getScriptProperties().getProperty("VISION_API_KEY");
    const url = "https://vision.googleapis.com/v1/images:annotate?key=" + apiKey;
    const resource = {
      requests: [{
        image: { content: base64 },
        features: [{ type: "TEXT_DETECTION", maxResults: 1 }]
      }]
    };
    const response = UrlFetchApp.fetch(url, {
      method: "POST",
      contentType: "application/json",
      payload: JSON.stringify(resource)
    });
    const result = JSON.parse(response.getContentText());
    const texto = result?.responses?.[0]?.fullTextAnnotation?.text || "";
    return respuestaJSON({ ok: true, texto });
  } catch(err) {
    return respuestaJSON({ ok: false, error: err.message });
  }
}

function obtenerOCrearCarpeta(nombre, padre) {
  const carpetas = padre.getFoldersByName(nombre);
  if (carpetas.hasNext()) return carpetas.next();
  return padre.createFolder(nombre);
}

// Devuelve una imagen en base64 (lo usa el reporte para el logo del club).
// Solo entrega archivos que estén dentro de App-Carnet.
function obtenerImagenBase64(fileId) {
  try {
    const file = DriveApp.getFileById(fileId);
    if (!estaEnAppCarnet(file)) {
      return { error: "Archivo fuera de App-Carnet" };
    }
    const blob = file.getBlob();
    const base64 = Utilities.base64Encode(blob.getBytes());
    const mimeType = blob.getContentType();
    return { base64: base64, mimeType: mimeType };
  } catch(e) {
    return { error: e.toString() };
  }
}
