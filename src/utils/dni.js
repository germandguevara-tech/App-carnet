// Lectura automática del DNI: manda las fotos al script de Drive, que usa el servicio
// de Google que lee texto (Cloud Vision), y saca del texto apellido, nombre, DNI y
// fecha de nacimiento. La usan la inscripción del club y los dos formularios públicos.

function parsearMRZ(texto) {
  const lineas = texto.split("\n").map(l => l.trim()).filter(Boolean);
  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i];
    if (linea.match(/^IDARG\d{7,8}/)) {
      const dni = linea.match(/IDARG(\d{7,8})/)?.[1] || "";
      const linea2 = lineas[i + 1] || "";
      const linea3 = lineas[i + 2] || "";
      let fechaNacimiento = "";
      const fechaMatch = linea2.match(/(\d{6})\d?[MF]/);
      if (fechaMatch) {
        const f = fechaMatch[1];
        const anio = parseInt(f.substring(0,2));
        const anioCompleto = anio > 30 ? `19${f.substring(0,2)}` : `20${f.substring(0,2)}`;
        const mes = f.substring(2,4);
        const dia = f.substring(4,6);
        const mesNum = parseInt(mes);
        const diaNum = parseInt(dia);
        if (mesNum >= 1 && mesNum <= 12 && diaNum >= 1 && diaNum <= 31) {
          fechaNacimiento = `${anioCompleto}-${mes}-${dia}`;
        }
      }
      let apellido = "", nombre = "";
      if (linea3.includes("<<")) {
        const partes = linea3.split("<<");
        apellido = partes[0].replace(/</g, " ").trim();
        nombre = (partes[1] || "").replace(/</g, " ").trim();
      }
      if (dni || apellido) return { dni, apellido, nombre, fechaNacimiento };
    }
  }
  return null;
}

function parsearOCR(texto) {
  if (!texto) return null;
  const lineas = texto.split("\n").map(l => l.trim()).filter(Boolean);
  let apellido = "", nombre = "", dni = "", fechaNacimiento = "";
  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i];
    const siguiente = lineas[i + 1] || "";
    if (linea.match(/Apellido|Surname/i)) {
      let j = i + 1;
      while (j < lineas.length && j < i + 4) {
        const candidato = lineas[j].replace(/[^A-Za-zÁÉÍÓÚáéíóúÑñ\s]/g, "").trim();
        if (candidato.length > 1 && !candidato.toUpperCase().includes("EXTRANJERO") && !candidato.toUpperCase().includes("DOCUMENT")) {
          apellido = candidato; break;
        }
        j++;
      }
    }
    if (linea.match(/^Nombre|^Name/i) && !linea.match(/Nacimiento|birth/i)) {
      const val = siguiente.replace(/EXTRANJERO/gi, "").replace(/[^A-Za-zÁÉÍÓÚáéíóúÑñ\s]/g, "").trim();
      if (val.length > 1) nombre = val;
    }
    if (linea.match(/Documento|Document/i)) {
      const dniLimpio = siguiente.replace(/\./g, "").replace(/\s/g, "");
      const dniMatch = dniLimpio.match(/\d{7,8}/);
      if (dniMatch) dni = dniMatch[0];
    }
    if (linea.match(/nacimiento|birth/i)) {
      const sig = siguiente.replace(/\//g, " ").replace(/\s+/g, " ").trim();
      const formatoPuntos = sig.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
      if (formatoPuntos) {
        fechaNacimiento = `${formatoPuntos[3]}-${formatoPuntos[2].padStart(2,"0")}-${formatoPuntos[1].padStart(2,"0")}`;
      } else {
        const meses = { ENE:"01",JAN:"01",FEB:"02",MAR:"03",ABR:"04",APR:"04",MAY:"05",JUN:"06",JUL:"07",AGO:"08",AUG:"08",SEP:"09",OCT:"10",NOV:"11",DIC:"12",DEC:"12" };
        const p = sig.match(/(\d{1,2})\s+([A-Z]{3})\s+[A-Z]{3}\s+(\d{4})/);
        if (p) fechaNacimiento = `${p[3]}-${meses[p[2]]||"01"}-${p[1].padStart(2,"0")}`;
      }
    }
  }
  if (apellido || nombre || dni) return { apellido, nombre, dni, fechaNacimiento };
  return null;
}

function fechaValida(f) {
  if (!f) return false;
  const partes = f.split("-");
  if (partes.length !== 3) return false;
  const mes = parseInt(partes[1]);
  const dia = parseInt(partes[2]);
  return mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31;
}

function combinarDatos(resultados) {
  const combined = { apellido:"", nombre:"", dni:"", fechaNacimiento:"" };
  for (const r of resultados) {
    if (!r) continue;
    if (!combined.apellido && r.apellido && !r.apellido.toLowerCase().includes("document") && !r.apellido.toUpperCase().includes("EXTRANJERO")) combined.apellido = r.apellido;
    if (!combined.nombre && r.nombre && !r.nombre.toLowerCase().includes("document") && !r.nombre.toUpperCase().includes("EXTRANJERO")) combined.nombre = r.nombre;
    if (!combined.dni && r.dni) combined.dni = r.dni;
    if (!combined.fechaNacimiento && r.fechaNacimiento && fechaValida(r.fechaNacimiento)) combined.fechaNacimiento = r.fechaNacimiento;
  }
  return combined;
}

// Texto que encuentra Google en una foto (data URL del recorte o archivo). null si falla.
async function leerTextoDeImagen(fotoOArchivo) {
  try {
    const dataUrl = typeof fotoOArchivo === "string" ? fotoOArchivo : await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = e => resolve(e.target.result);
      reader.onerror = reject;
      reader.readAsDataURL(fotoOArchivo);
    });
    const [header, base64] = dataUrl.split(",");
    const mimeType = header.match(/data:([^;]+)/)?.[1] || fotoOArchivo.type || "image/jpeg";
    const response = await fetch(import.meta.env.VITE_DRIVE_SCRIPT_URL, {
      method: "POST",
      body: JSON.stringify({ action: "leerDNI", base64, mimeType })
    });
    const data = await response.json();
    return data.ok ? data.texto : null;
  } catch (e) {
    return null;
  }
}

// Lee las dos fotos del DNI y devuelve { apellido, nombre, dni, fechaNacimiento }
// (vacíos los que no pudo leer). La zona de abajo del dorso (MRZ) tiene prioridad.
export async function leerDatosDNI(fotoFrente, fotoDorso) {
  const [textoFrente, textoDorso] = await Promise.all([leerTextoDeImagen(fotoFrente), leerTextoDeImagen(fotoDorso)]);
  const mrzFrente = textoFrente ? parsearMRZ(textoFrente) : null;
  const mrzDorso = textoDorso ? parsearMRZ(textoDorso) : null;
  const ocrFrente = textoFrente ? parsearOCR(textoFrente) : null;
  const ocrDorso = textoDorso ? parsearOCR(textoDorso) : null;
  return combinarDatos([mrzDorso || mrzFrente, ocrFrente || ocrDorso]);
}
