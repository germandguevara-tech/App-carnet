export function normalizarTexto(texto) {
  if (!texto) return "";
  return texto
    .toUpperCase()
    .replace(/,/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizarDNI(dni) {
  if (!dni) return "";
  return dni.replace(/\./g, "").replace(/\s/g, "").trim();
}

// Orden alfabético sin distinguir mayúsculas ni acentos, y con "Club 2" antes que "Club 10"
const alfabetico = new Intl.Collator("es", { sensitivity: "base", numeric: true });
export const compararNombres = (a, b) => alfabetico.compare((a || "").trim(), (b || "").trim());
export const ordenarPorNombre = lista => [...lista].sort((a, b) => compararNombres(a.nombre, b.nombre));
