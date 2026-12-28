import { useState, useEffect } from "react";
import { db } from "../../firebase";
import { collection, getDocs, doc, getDoc, updateDoc, deleteDoc, query, where, limit, writeBatch } from "firebase/firestore";
import FotoPrivada from "../../components/FotoPrivada";
import { urlVisualizacion, renombrarArchivoPorId, carpetaDriveDe, idDeUrlDrive, nombresArchivosGuardados, nombresArchivosJugador, eliminarArchivosDeDrive } from "../../utils/drive";
import { descargarExcel } from "../../utils/excel";
import { textoVencimientoCarnet } from "../../utils/carnet";
import { normalizarTexto, normalizarDNI } from "../../utils/texto";
import ModalReporte from "./ModalReporte";
import HistorialJugador from "./HistorialJugador";
import { verificarReglas, rangoDeAnios, fueraDeRango, esIncorporacion, inicioIncorporaciones, mitadDeAnioActiva } from "../../utils/inscripcion";
import { cargarConfigGeneral, MOTIVOS_RECHAZO_DEFAULT } from "../../utils/config";
import Icono from "../../components/Icono";

const s = {
  titulo: { fontSize:22, fontWeight:600, color:"#1e3a4a", margin:0 },
  th: { padding:"10px 14px", fontSize:11, fontWeight:600, color:"#8a9eaa", textTransform:"uppercase", letterSpacing:"0.6px", textAlign:"left", borderBottom:"1px solid #ede5d5", whiteSpace:"nowrap" },
  td: { padding:"10px 14px", fontSize:13, color:"#1e3a4a", borderBottom:"1px solid #f5f0e8", verticalAlign:"middle", cursor:"pointer" },
  select: { padding:"9px 12px", border:"1.5px solid #ede5d5", borderRadius:8, fontSize:13, outline:"none", background:"white", width:"100%" },
  btn: { background:"#1e3a4a", color:"white", border:"none", borderRadius:8, padding:"9px 18px", fontSize:13, fontWeight:600, cursor:"pointer" },
  btnSm: (color) => ({ background:color, color:"white", border:"none", borderRadius:6, padding:"5px 12px", fontSize:12, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }),
};

const ESTADO_COLORES = { pendiente:"#c9a84c", habilitado:"#1a6e4a", rechazado:"#c0392b", baja_solicitada:"#8a9eaa", inactivo:"#444", reactivacion_solicitada:"#2563eb" };
const ESTADO_BG = { pendiente:"#fff8e1", habilitado:"#e8f5ee", rechazado:"#fdecea", baja_solicitada:"#f5f0e8", inactivo:"#f0f0f0", reactivacion_solicitada:"#e8f0fe" };
const ESTADO_LABEL = { pendiente:"Pendiente", habilitado:"Habilitado", rechazado:"Rechazado", baja_solicitada:"Baja solicitada", inactivo:"Inactivo", reactivacion_solicitada:"Reactivación" };

// Opciones del filtro de estado (la cantidad se agrega al mostrarlas)
const OPCIONES_ESTADO = [
  ["", "Todos"],
  ["pendiente", "Pendiente"],
  ["habilitado", "Habilitado"],
  ["rechazado", "Rechazado"],
  ["baja_solicitada", "Baja solicitada"],
  ["inactivo", "Inactivo"],
  ["reactivacion_solicitada", "Reactivación"],
  ["duplicado_entre_clubes", "Duplicado entre clubes"],
  ["fuera_de_categoria", "Fuera de categoría"],
  ["incorporacion", "Incorporaciones"], // solo si el torneo tiene inscripción de mitad de año
];

function EtiquetaEstado({ estado, grande }) {
  return (
    <span style={{ background: ESTADO_BG[estado] || "#f0f0f0", color: ESTADO_COLORES[estado] || "#444", borderRadius:6, padding: grande ? "3px 10px" : "2px 8px", fontSize:11, fontWeight:600, whiteSpace:"nowrap" }}>
      {ESTADO_LABEL[estado] || estado}
    </span>
  );
}



function ThOrdenable({ campo, label, sortBy, sortDir, onSort, style }) {
  const activo = sortBy === campo;
  return (
    <th
      style={{ ...s.th, ...style, cursor:"pointer", userSelect:"none" }}
      onClick={() => onSort(campo)}
      title="Ordenar"
    >
      {label} <span style={{ fontSize:9, color: activo ? "#1e3a4a" : "#c9c2b3" }}>{activo ? (sortDir === "asc" ? "▲" : "▼") : "▲▼"}</span>
    </th>
  );
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 768);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const handler = e => setIsMobile(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return isMobile;
}

export default function Inscriptos() {
  const isMobile = useIsMobile();
  const [jugadores, setJugadores] = useState([]);
  const [torneos, setTorneos] = useState([]);
  const [clubes, setClubes] = useState([]);
  const [torneoFiltro, setTorneoFiltro] = useState("");
  const [clubFiltro, setClubFiltro] = useState("");
  const [estadoFiltro, setEstadoFiltro] = useState("pendiente");
  const [loading, setLoading] = useState(false);
  const [jugadorSeleccionado, setJugadorSeleccionado] = useState(null);
  const [verHistorial, setVerHistorial] = useState(false);
  // Motivos de rechazo: se editan en Configuración
  const [motivosRechazo, setMotivosRechazo] = useState(MOTIVOS_RECHAZO_DEFAULT);
  const [motivoRechazo, setMotivoRechazo] = useState(MOTIVOS_RECHAZO_DEFAULT[0]);
  const [editando, setEditando] = useState(false);
  const [datosEdit, setDatosEdit] = useState({});
  const [confirmandoEliminar, setConfirmandoEliminar] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [duplicados, setDuplicados] = useState([]);
  const [duplicadosInfo, setDuplicadosInfo] = useState({});
  const [sortBy, setSortBy] = useState("fecha");
  const [sortDir, setSortDir] = useState("desc");
  const [categoriaFiltro, setCategoriaFiltro] = useState("");
  const [categorias, setCategorias] = useState([]);
  const [todasCategorias, setTodasCategorias] = useState([]);
  const [fueraCategoriaIds, setFueraCategoriaIds] = useState([]);
  const [seleccionados, setSeleccionados] = useState([]);
  const [pagina, setPagina] = useState(1);
  const [mostrarReporte, setMostrarReporte] = useState(false);
  const [conteos, setConteos] = useState({});
  const [habilitandoVarios, setHabilitandoVarios] = useState(false);
  const PORPAGINA = 20;

  useEffect(() => { cargarFiltros(); }, []);
  useEffect(() => { if(torneoFiltro) { setPagina(1); cargarJugadores(); } }, [torneoFiltro, clubFiltro, estadoFiltro, sortBy, sortDir, categoriaFiltro]);
  useEffect(() => { setSeleccionados([]); }, [torneoFiltro, clubFiltro, estadoFiltro, categoriaFiltro]);
  useEffect(() => { setClubFiltro(""); }, [torneoFiltro]);

  // Escape cierra la ventana del jugador
  useEffect(() => {
    if (!jugadorSeleccionado) return;
    // Si está abierto el historial, Escape cierra solo el historial
    const handler = e => { if (e.key === "Escape" && !eliminando) { if (verHistorial) setVerHistorial(false); else cerrarDetalle(); } };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [jugadorSeleccionado, eliminando, verHistorial]);

  async function cargarFiltros() {
    // Se carga todo antes de elegir el torneo: así la primera carga de jugadores
    // ya tiene las categorías (para marcar "fuera de categoría") y los clubes.
    const [snapT, snapC, snapCats, config] = await Promise.all([
      getDocs(collection(db, "torneos_carnet")),
      getDocs(collection(db, "clubes_carnet")),
      getDocs(collection(db, "categorias_carnet")),
      cargarConfigGeneral(),
    ]);
    setMotivosRechazo(config.motivosRechazo);
    setMotivoRechazo(config.motivosRechazo[0]);
    const listaTorneos = snapT.docs.map(d => ({ id:d.id, ...d.data() }));
    setTorneos(listaTorneos);
    setClubes(snapC.docs.map(d => ({ id:d.id, ...d.data() })));
    setTodasCategorias(snapCats.docs.map(d => ({ id:d.id, ...d.data() })));
    const activo = listaTorneos.find(t => t.estado === "activo");
    if (activo) setTorneoFiltro(activo.id);
    else if (listaTorneos.length > 0) setTorneoFiltro(listaTorneos[0].id);
  }

  // Solo los jugadores del torneo elegido (no todos los de todos los torneos)
  async function traerJugadoresDelTorneo() {
    const snap = await getDocs(query(collection(db, "jugadores_carnet"), where("torneoId", "==", torneoFiltro)));
    return snap.docs.map(d => ({ id:d.id, ...d.data() }));
  }

  async function cargarJugadores() {
    setLoading(true);
    const listaTorneo = await traerJugadoresDelTorneo();
    let lista;
    const cats = [...new Set(listaTorneo.map(j => j.categoria).filter(Boolean))].sort();
    setCategorias(cats);

    // Detección de jugadores fuera de categoría
    const torneoActual = torneos.find(t => t.id === torneoFiltro);
    const fueraCat = [];
    if (torneoActual?.categorias) {
      const rangoMap = {};
      (torneoActual.categorias || []).forEach(c => {
        const rango = typeof c === "object" && c.id ? rangoDeAnios(c) : null;
        if (rango) rangoMap[c.id] = rango;
      });
      const nombreToId = {};
      todasCategorias.forEach(c => { nombreToId[c.nombre] = c.id; });
      listaTorneo.forEach(j => {
        const catId = nombreToId[j.categoria];
        if (!catId) return;
        if (fueraDeRango(rangoMap[catId], j.fechaNacimiento)) fueraCat.push(j.id);
      });
    }
    setFueraCategoriaIds(fueraCat);

    // Detección de duplicados: mismo DNI en distintos clubes. No cuenta inactivos ni
    // rechazados, ni directivos (pueden estar en varios clubes), y no aplica si el
    // torneo permite inscribir al mismo jugador en distintos clubes.
    const dniCount = {};
    const esDirectivo = nombre => todasCategorias.find(c => c.nombre === nombre)?.tipo === "directivo";
    if (torneoActual?.permitirVariosClubes !== true) {
      listaTorneo.forEach(j => {
        if (!["inactivo", "rechazado"].includes(j.estado) && !esDirectivo(j.categoria)) {
          if (!dniCount[j.dni]) dniCount[j.dni] = [];
          dniCount[j.dni].push(j.clubId);
        }
      });
    }
    const dupInfo = {};
    Object.entries(dniCount).forEach(([dni, clubIds]) => {
      const unicos = [...new Set(clubIds)];
      if (unicos.length > 1) dupInfo[dni] = unicos;
    });
    setDuplicados(Object.keys(dupInfo));
    setDuplicadosInfo(dupInfo);

    // Cantidad por estado (con el club y la categoría elegidos), para mostrar en el filtro
    const base = listaTorneo
      .filter(j => !clubFiltro || j.clubId === clubFiltro)
      .filter(j => !categoriaFiltro || j.categoria === categoriaFiltro);
    const cont = { "": base.length };
    base.forEach(j => { cont[j.estado] = (cont[j.estado] || 0) + 1; });
    cont.duplicado_entre_clubes = base.filter(j => dupInfo[j.dni]).length;
    cont.fuera_de_categoria = base.filter(j => fueraCat.includes(j.id)).length;
    cont.incorporacion = base.filter(j => esIncorporacion(j, torneoActual)).length;
    setConteos(cont);

    lista = listaTorneo.slice();
    if (estadoFiltro === "duplicado_entre_clubes") {
      lista = lista.filter(j => dupInfo[j.dni]);
    } else if (estadoFiltro === "fuera_de_categoria") {
      lista = lista.filter(j => fueraCat.includes(j.id));
      if (clubFiltro) lista = lista.filter(j => j.clubId === clubFiltro);
    } else if (estadoFiltro === "incorporacion") {
      lista = lista.filter(j => esIncorporacion(j, torneos.find(t => t.id === torneoFiltro)));
      if (clubFiltro) lista = lista.filter(j => j.clubId === clubFiltro);
    } else {
      if (clubFiltro) lista = lista.filter(j => j.clubId === clubFiltro);
      if (estadoFiltro) lista = lista.filter(j => j.estado === estadoFiltro);
    }
    if (categoriaFiltro) lista = lista.filter(j => j.categoria === categoriaFiltro);
    lista = lista.sort((a, b) => compararJugadores(a, b, sortBy, sortDir));
    setJugadores(lista);
    setLoading(false);
  }

  async function cambiarEstado(id, estado, motivo="") {
    // Al reactivar un inactivo, revisar que no esté en otro club ni que sea un pase no permitido
    const j = jugadorSeleccionado?.id === id ? jugadorSeleccionado : jugadores.find(x => x.id === id);
    if (j && ["inactivo", "reactivacion_solicitada"].includes(j.estado) && ["habilitado", "pendiente"].includes(estado)) {
      const torneo = torneos.find(t => t.id === j.torneoId);
      const errores = await verificarReglas({ dni: j.dni, torneo, torneoId: j.torneoId, clubId: j.clubId, categorias: todasCategorias, categoriaNombre: j.categoria, fechaNacimiento: j.fechaNacimiento, excluirId: id });
      if (errores.length > 0 && !confirm(`• ${errores.join("\n• ")}\n\n¿Reactivarlo igual?`)) return;
    }
    // El que vuelve a mitad de año ocupa una incorporación: se anota desde cuándo
    const vuelve = j && ["inactivo", "reactivacion_solicitada"].includes(j.estado) && ["habilitado", "pendiente"].includes(estado)
      && mitadDeAnioActiva(torneos.find(t => t.id === j.torneoId));
    const cambios = { estado, motivoRechazo: motivo, ...(vuelve ? { incorporadoEn: new Date() } : {}) };
    await updateDoc(doc(db, "jugadores_carnet", id), { ...cambios, revisadoEn: new Date() });
    await cargarJugadores();
    if (jugadorSeleccionado?.id === id) {
      setJugadorSeleccionado(prev => ({ ...prev, ...cambios }));
    }
  }

  function getNombreClub(uid) {
    return clubes.find(c => c.uid === uid)?.nombre || "—";
  }

  function compararJugadores(a, b, campo, dir) {
    let cmp = 0;
    if (campo === "apellido") {
      cmp = `${a.apellido || ""} ${a.nombre || ""}`.localeCompare(`${b.apellido || ""} ${b.nombre || ""}`);
    } else if (campo === "dni") {
      const dniA = parseInt(String(a.dni || "").replace(/\./g, ""), 10) || 0;
      const dniB = parseInt(String(b.dni || "").replace(/\./g, ""), 10) || 0;
      cmp = dniA - dniB;
    } else if (campo === "club") {
      cmp = getNombreClub(a.clubId).localeCompare(getNombreClub(b.clubId));
    } else {
      const fechaA = a.creadoEn?.toDate ? a.creadoEn.toDate() : new Date(a.creadoEn || 0);
      const fechaB = b.creadoEn?.toDate ? b.creadoEn.toDate() : new Date(b.creadoEn || 0);
      cmp = fechaA - fechaB;
    }
    return dir === "desc" ? -cmp : cmp;
  }

  function handleSort(campo) {
    if (sortBy === campo) {
      setSortDir(d => d === "asc" ? "desc" : "asc");
    } else {
      setSortBy(campo);
      setSortDir(campo === "fecha" ? "desc" : "asc");
    }
  }

  async function eliminarJugador() {
    setEliminando(true);
    const j = jugadorSeleccionado;
    try {
      await deleteDoc(doc(db, "jugadores_carnet", j.id));
      // Las fotos van a la papelera de Drive, salvo que otro registro las use
      // (los jugadores pasados con "Nueva edición" comparten las fotos con la edición anterior)
      const fotos = [["fotoCarnetUrl", j.fotoCarnetUrl], ["fotoDniFrente", j.fotoDniFrente], ["fotoDniDorso", j.fotoDniDorso]].filter(([, url]) => url);
      const libres = [];
      for (const [campo, url] of fotos) {
        const otros = await getDocs(query(collection(db, "jugadores_carnet"), where(campo, "==", url), limit(1)));
        if (otros.empty) libres.push(url);
      }
      await eliminarArchivosDeDrive(libres);
    } catch (err) {
      alert("Error al eliminar: " + err.message);
    }
    setEliminando(false);
    cerrarDetalle();
    await cargarJugadores();
  }

  function cerrarDetalle() {
    setJugadorSeleccionado(null);
    setVerHistorial(false);
    setConfirmandoEliminar(false);
    setEditando(false);
  }

  async function guardarEdicion() {
    const apellido = normalizarTexto(datosEdit.apellido);
    const nombre = normalizarTexto(datosEdit.nombre);
    const dni = normalizarDNI(datosEdit.dni);
    const categoria = datosEdit.categoria;

    const j = jugadorSeleccionado;
    if (!apellido || !nombre || !dni || !datosEdit.fechaNacimiento || !categoria) {
      alert("Completá todos los datos antes de guardar.");
      return;
    }
    // Si cambia el DNI, la fecha o la categoría, se revisan las reglas del torneo (años, otro club, pases, cupo)
    if (dni !== j.dni || categoria !== j.categoria || datosEdit.fechaNacimiento !== j.fechaNacimiento) {
      const torneo = torneos.find(t => t.id === j.torneoId);
      const errores = await verificarReglas({ dni, torneo, torneoId: j.torneoId, clubId: j.clubId, categorias: todasCategorias, categoriaNombre: categoria, fechaNacimiento: datosEdit.fechaNacimiento, excluirId: j.id, fichaActual: j });
      if (errores.length > 0 && !confirm(`• ${errores.join("\n• ")}\n\n¿Guardar igual?`)) return;
    }
    const { torneoNombre, clubNombre } = carpetaDriveDe(j, torneos, clubes);
    const fallos = [];
    // Se renombra cada archivo por su ID (no depende del nombre actual ni de la carpeta)
    const actuales = nombresArchivosGuardados(j);
    const nuevos = nombresArchivosJugador({ apellido, nombre, dni, categoria });
    const nombresFinales = { ...actuales };
    const archivos = [
      ["Foto carnet", "carnet", j.fotoCarnetUrl],
      ["DNI frente", "dniFrente", j.fotoDniFrente],
      ["DNI dorso", "dniDorso", j.fotoDniDorso],
    ];
    for (const [foto, clave, url] of archivos) {
      const fileId = idDeUrlDrive(url);
      if (!fileId || actuales[clave] === nuevos[clave]) continue;
      try {
        const res = await renombrarArchivoPorId(fileId, nuevos[clave]);
        if (res?.ok) nombresFinales[clave] = nuevos[clave];
        else fallos.push({ foto, nombreNuevo: nuevos[clave], error: res?.error || "error desconocido" });
      } catch (err) {
        fallos.push({ foto, nombreNuevo: nuevos[clave], error: err.message });
      }
    }

    await updateDoc(doc(db, "jugadores_carnet", jugadorSeleccionado.id), {
      apellido,
      nombre,
      dni,
      fechaNacimiento: datosEdit.fechaNacimiento,
      categoria,
      // Nombres con los que quedaron los archivos en Drive (para el Excel)
      nombresArchivos: nombresFinales,
    });
    setEditando(false);
    setJugadorSeleccionado(prev => ({ ...prev, ...datosEdit, apellido, nombre, dni }));
    await cargarJugadores();
    if (fallos.length > 0) {
      alert(
        "⚠️ Los datos se guardaron, pero no se pudo renombrar en Drive:\n\n" +
        fallos.map(f => `• ${f.foto}: ${f.error}`).join("\n") +
        `\n\nRevisá la carpeta "${torneoNombre} / ${clubNombre}" y renombrá a mano:\n` +
        fallos.map(f => `• ${f.nombreNuevo}`).join("\n")
      );
    }
  }

  // Habilita de una vez a los seleccionados que están pendientes
  async function habilitarSeleccionados() {
    const pendientes = jugadores.filter(j => seleccionados.includes(j.id) && j.estado === "pendiente");
    if (pendientes.length === 0) return;
    const otros = seleccionados.length - pendientes.length;
    if (!confirm(`¿Habilitar ${pendientes.length} jugador${pendientes.length === 1 ? "" : "es"} pendiente${pendientes.length === 1 ? "" : "s"}?` +
      (otros > 0 ? `\n\n(${otros} seleccionado${otros === 1 ? "" : "s"} no está${otros === 1 ? "" : "n"} pendiente${otros === 1 ? "" : "s"} y no cambia${otros === 1 ? "" : "n"}.)` : ""))) return;
    setHabilitandoVarios(true);
    try {
      for (let i = 0; i < pendientes.length; i += 400) {
        const batch = writeBatch(db);
        pendientes.slice(i, i + 400).forEach(j => batch.update(doc(db, "jugadores_carnet", j.id), { estado:"habilitado", motivoRechazo:"", revisadoEn: new Date() }));
        await batch.commit();
      }
      setSeleccionados([]);
      await cargarJugadores();
    } catch (err) {
      alert("Error al habilitar: " + err.message);
    }
    setHabilitandoVarios(false);
  }

  function toggleSeleccion(id) {
    setSeleccionados(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  function seleccionarTodos() {
    if (seleccionados.length === jugadores.length) {
      setSeleccionados([]);
    } else {
      setSeleccionados(jugadores.map(j => j.id));
    }
  }

  async function handleDescargarExcel() {
    const { rutaBase } = await cargarConfigGeneral();
    let lista = await traerJugadoresDelTorneo();
    if (estadoFiltro === "duplicado_entre_clubes") {
      lista = lista.filter(j => duplicados.includes(j.dni));
    } else if (estadoFiltro === "fuera_de_categoria") {
      lista = lista.filter(j => fueraCategoriaIds.includes(j.id));
      if (clubFiltro) lista = lista.filter(j => j.clubId === clubFiltro);
    } else if (estadoFiltro === "incorporacion") {
      lista = lista.filter(j => esIncorporacion(j, torneos.find(t => t.id === torneoFiltro)));
      if (clubFiltro) lista = lista.filter(j => j.clubId === clubFiltro);
    } else {
      if (clubFiltro) lista = lista.filter(j => j.clubId === clubFiltro);
      if (estadoFiltro) lista = lista.filter(j => j.estado === estadoFiltro);
    }
    if (categoriaFiltro) lista = lista.filter(j => j.categoria === categoriaFiltro);
    if (seleccionados.length > 0) lista = lista.filter(j => seleccionados.includes(j.id));
    lista = lista.sort((a, b) => compararJugadores(a, b, sortBy, sortDir));
    const listaConNombres = lista.map(j => {
      const clubNombre = (clubes.find(c => c.uid === j.clubId)?.nombre || "").trim();
      const torneoNombre = (torneos.find(t => t.id === j.torneoId)?.nombre || "").trim();
      // Las rutas usan la carpeta de Drive donde están las fotos (puede ser de una edición anterior)
      const carpeta = carpetaDriveDe(j, torneos, clubes);
      const base = `${rutaBase}\\${carpeta.torneoNombre}\\${carpeta.clubNombre}`;
      const archivos = nombresArchivosGuardados(j);
      const rutaCarnet = rutaBase ? `${base}\\${archivos.carnet}` : "";
      const rutaDniFrente = rutaBase ? `${base}\\${archivos.dniFrente}` : "";
      const rutaDniDorso = rutaBase ? `${base}\\${archivos.dniDorso}` : "";
      const venceCarnet = textoVencimientoCarnet(j, torneos.find(t => t.id === j.torneoId));
      return { ...j, clubNombre, torneoNombre, rutaCarnet, rutaDniFrente, rutaDniDorso, venceCarnet };
    });
    const torneoNombre = torneos.find(t => t.id === torneoFiltro)?.nombre || "todos";
    descargarExcel(listaConNombres, `Inscriptos-${torneoNombre}`);
  }

  const jugadoresPaginados = jugadores.slice((pagina-1)*PORPAGINA, pagina*PORPAGINA);
  const totalPaginas = Math.ceil(jugadores.length / PORPAGINA);

  // ─── Filtros selects (compartido mobile/desktop) ─────────────────────────────
  const selectEstado = estilo => (
    <select style={estilo} value={estadoFiltro} onChange={e => setEstadoFiltro(e.target.value)}>
      {OPCIONES_ESTADO.filter(([valor]) => valor !== "incorporacion" || estadoFiltro === valor || inicioIncorporaciones(torneoActual)).map(([valor, texto]) => (
        <option key={valor} value={valor}>{texto} ({conteos[valor] || 0})</option>
      ))}
    </select>
  );

  const clubesDelTorneo = torneoFiltro ? clubes.filter(c => c.torneoId === torneoFiltro) : clubes;
  const torneoActual = torneos.find(t => t.id === torneoFiltro);
  const categoriasDelTorneo = (torneoActual?.categorias || [])
    .map(tc => todasCategorias.find(c => c.id === (typeof tc === "string" ? tc : tc.id)))
    .filter(Boolean)
    .map(c => c.nombre);

  return (
    <div style={{ overflow:"hidden" }}>
      {/* Header */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.5rem", flexWrap:"wrap", gap:8 }}>
        <div style={s.titulo}><Icono nombre="personas" tam={25} style={{ verticalAlign:"-4px", marginRight:8 }} />Inscriptos</div>
        <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
          {seleccionados.length > 0 && (
            <span style={{ fontSize:13, color:"#8a9eaa" }}>{seleccionados.length} sel.</span>
          )}
          {(() => {
            const cant = jugadores.filter(j => seleccionados.includes(j.id) && j.estado === "pendiente").length;
            return cant > 0 && (
              <button style={{ ...s.btn, background:"#1a6e4a", opacity: habilitandoVarios ? 0.7 : 1 }} onClick={habilitarSeleccionados} disabled={habilitandoVarios}>
                {habilitandoVarios ? "Habilitando..." : `✓ Habilitar (${cant})`}
              </button>
            );
          })()}
          <button style={{ ...s.btn, background:"#8a9eaa" }} onClick={seleccionarTodos}>
            {seleccionados.length === jugadores.length && jugadores.length > 0 ? "✗ Todos" : "✓ Todos"}
          </button>
          <button style={{ ...s.btn, background:"#1a6e4a" }} onClick={handleDescargarExcel}>
            <Icono nombre="descargar" texto />{seleccionados.length > 0 ? `(${seleccionados.length})` : "Excel"}
          </button>
          <button style={{ ...s.btn, background:"#7c3aed" }} onClick={() => setMostrarReporte(true)}>
            <Icono nombre="impresora" texto />Reportes
          </button>
        </div>
      </div>

      {duplicados.length > 0 && (
        <div style={{ background:"#fdecea", border:"1.5px solid #c0392b", borderRadius:10, padding:"10px 16px", marginBottom:"1rem", fontSize:13, color:"#c0392b" }}>
          <Icono nombre="alerta" texto />{duplicados.length} jugador{duplicados.length > 1 ? "es" : ""} inscripto{duplicados.length > 1 ? "s" : ""} en más de un club: DNI {duplicados.join(", ")}
        </div>
      )}

      {/* Filtros — grilla 2 cols en mobile, flex en desktop */}
      {isMobile ? (
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:"1rem" }}>
          <div style={{ gridColumn:"span 2" }}>
            <select style={s.select} value={torneoFiltro} onChange={e => setTorneoFiltro(e.target.value)}>
              {torneos.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            </select>
          </div>
          <select style={s.select} value={clubFiltro} onChange={e => setClubFiltro(e.target.value)}>
            <option value="">Todos los clubes</option>
            {clubesDelTorneo.map(c => <option key={c.id} value={c.uid}>{c.nombre}</option>)}
          </select>
          {selectEstado(s.select)}
          <select style={s.select} value={categoriaFiltro} onChange={e => setCategoriaFiltro(e.target.value)}>
            <option value="">Todas las cat.</option>
            {categorias.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select
            style={s.select}
            value={`${sortBy}-${sortDir}`}
            onChange={e => { const [campo, dir] = e.target.value.split("-"); setSortBy(campo); setSortDir(dir); }}
          >
            <option value="fecha-desc">Más recientes</option>
            <option value="fecha-asc">Más antiguos</option>
            <option value="apellido-asc">Apellido A-Z</option>
            <option value="apellido-desc">Apellido Z-A</option>
            <option value="dni-asc">DNI menor-mayor</option>
            <option value="dni-desc">DNI mayor-menor</option>
            <option value="club-asc">Club A-Z</option>
            <option value="club-desc">Club Z-A</option>
          </select>
        </div>
      ) : (
        <div style={{ display:"flex", gap:8, marginBottom:"1rem", flexWrap:"wrap", alignItems:"center" }}>
          <select style={{ ...s.select, flex:2, minWidth:160 }} value={torneoFiltro} onChange={e => setTorneoFiltro(e.target.value)}>
            {torneos.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          </select>
          <select style={{ ...s.select, flex:1, minWidth:120 }} value={clubFiltro} onChange={e => setClubFiltro(e.target.value)}>
            <option value="">Todos los clubes</option>
            {clubesDelTorneo.map(c => <option key={c.id} value={c.uid}>{c.nombre}</option>)}
          </select>
          {selectEstado({ ...s.select, flex:1, minWidth:150 })}
          <select style={{ ...s.select, flex:1, minWidth:110 }} value={categoriaFiltro} onChange={e => setCategoriaFiltro(e.target.value)}>
            <option value="">Todas las cat.</option>
            {categorias.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      )}

      {/* ─── Vista mobile: tarjetas ─────────────────────────────────────────── */}
      {isMobile ? (
        <div>
          {loading && <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>Cargando...</div>}
          {!loading && jugadores.length === 0 && <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>No hay jugadores.</div>}
          {jugadoresPaginados.map(j => (
            <div
              key={j.id}
              onClick={() => setJugadorSeleccionado(j)}
              style={{
                background: fueraCategoriaIds.includes(j.id) ? "rgba(245, 158, 11, 0.18)" : "white",
                borderRadius: 10,
                border: "1px solid #ede5d5",
                padding: "12px",
                marginBottom: 8,
                cursor: "pointer",
              }}
            >
              <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                <div style={{ width:32, height:32, borderRadius:"50%", overflow:"hidden", background:"#f5f0e8", flexShrink:0, display:"flex", alignItems:"center", justifyContent:"center" }}>
                  {j.fotoCarnetUrl
                    ? <img src={urlVisualizacion(j.fotoCarnetUrl)} style={{ width:"100%", height:"100%", objectFit:"cover" }} />
                    : <span style={{ fontSize:14 }}><Icono nombre="persona" tam="1em" color="#8a9eaa" /></span>}
                </div>
                <div style={{ flex:1, fontWeight:600, fontSize:14, color:"#1e3a4a", minWidth:0, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", textTransform:"uppercase" }}>
                  {duplicados.includes(j.dni) && (
                    <span title={`También en: ${(duplicadosInfo[j.dni]||[]).filter(cid=>cid!==j.clubId).map(cid=>getNombreClub(cid)).join(", ")}`} style={{ color:"#c0392b", marginRight:4, cursor:"help" }}><Icono nombre="alerta" tam="1.2em" color="currentColor" /></span>
                  )}
                  {j.apellido}, {j.nombre}
                </div>
                <input
                  type="checkbox"
                  checked={seleccionados.includes(j.id)}
                  onChange={() => toggleSeleccion(j.id)}
                  onClick={e => e.stopPropagation()}
                />
              </div>
              <div style={{ display:"flex", gap:8, marginTop:8, alignItems:"center", flexWrap:"wrap" }}>
                {j.categoria && <span style={{ fontSize:12, color:"#4a6070" }}>{j.categoria}</span>}
                {j.categoria && <span style={{ fontSize:12, color:"#ced4da" }}>·</span>}
                <span style={{ fontSize:12, color:"#4a6070" }}>{getNombreClub(j.clubId)}</span>
                <EtiquetaEstado estado={j.estado} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* ─── Vista desktop: tabla ──────────────────────────────────────────── */
        <div style={{ background:"white", borderRadius:12, border:"1px solid #ede5d5", overflow:"hidden" }}>
          <table style={{ width:"100%", tableLayout:"fixed", borderCollapse:"collapse" }}>
            <colgroup>
              <col style={{ width:40 }} />
              <col style={{ width:60 }} />
              <col />
              <col style={{ width:100 }} />
              <col style={{ width:100 }} />
              <col style={{ width:90 }} />
              <col style={{ width:90 }} />
              <col style={{ width:90 }} />
              <col style={{ width:80 }} />
            </colgroup>
            <thead style={{ background:"#f5f0e8" }}>
              <tr>
                <th style={{ ...s.th, width:40, textAlign:"center" }}>
                  <input type="checkbox" checked={seleccionados.length === jugadores.length && jugadores.length > 0} onChange={seleccionarTodos} />
                </th>
                <th style={s.th}>Foto</th>
                <ThOrdenable campo="apellido" label="Apellido y nombre" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <ThOrdenable campo="dni" label="DNI" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <th style={s.th}>Fecha nac.</th>
                <th style={s.th}>Categoría</th>
                <ThOrdenable campo="club" label="Club" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <th style={{ ...s.th, textAlign:"center" }}>Estado</th>
                <ThOrdenable campo="fecha" label="Fecha" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} style={{ textAlign:"center" }} />
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={9} style={{ ...s.td, textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>Cargando...</td></tr>}
              {!loading && jugadores.length === 0 && <tr><td colSpan={9} style={{ ...s.td, textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>No hay jugadores.</td></tr>}
              {jugadoresPaginados.map(j => (
                <tr key={j.id} onClick={() => setJugadorSeleccionado(j)} style={{ cursor:"pointer", background: fueraCategoriaIds.includes(j.id) ? "rgba(245, 158, 11, 0.18)" : "white" }}
                  onMouseEnter={e => e.currentTarget.style.background="#f9f7f4"}
                  onMouseLeave={e => e.currentTarget.style.background=fueraCategoriaIds.includes(j.id) ? "rgba(245, 158, 11, 0.18)" : "white"}>
                  <td style={{ ...s.td, textAlign:"center" }} onClick={e => e.stopPropagation()}>
                    <input type="checkbox" checked={seleccionados.includes(j.id)} onChange={() => toggleSeleccion(j.id)} />
                  </td>
                  <td style={s.td}>
                    <div style={{ width:32, height:43, borderRadius:4, overflow:"hidden", background:"#f5f0e8", display:"flex", alignItems:"center", justifyContent:"center" }}>
                      {j.fotoCarnetUrl ? <img src={urlVisualizacion(j.fotoCarnetUrl)} style={{ width:"100%", height:"100%", objectFit:"cover" }} /> : <span style={{ fontSize:14 }}><Icono nombre="persona" tam="1em" color="#8a9eaa" /></span>}
                    </div>
                  </td>
                  <td style={{ ...s.td, fontWeight:600, wordBreak:"break-word", textTransform:"uppercase" }}>
                    {duplicados.includes(j.dni) && (
                      <span
                        title={`También en: ${(duplicadosInfo[j.dni] || []).filter(cid => cid !== j.clubId).map(cid => getNombreClub(cid)).join(", ")}`}
                        style={{ color:"#c0392b", marginRight:4, cursor:"help" }}
                      ><Icono nombre="alerta" tam="1em" color="currentColor" /></span>
                    )}
                    {j.apellido}, {j.nombre}
                  </td>
                  <td style={{ ...s.td, whiteSpace:"nowrap" }}>{j.dni}</td>
                  <td style={{ ...s.td, whiteSpace:"nowrap" }}>{j.fechaNacimiento ? j.fechaNacimiento.split("-").reverse().join("/") : "—"}</td>
                  <td style={{ ...s.td, whiteSpace:"nowrap" }}>{j.categoria}</td>
                  <td style={{ ...s.td, whiteSpace:"nowrap" }}>{getNombreClub(j.clubId)}</td>
                  <td style={{ ...s.td, textAlign:"center", whiteSpace:"nowrap" }}>
                    <EtiquetaEstado estado={j.estado} grande />
                  </td>
                  <td style={{ ...s.td, fontSize:11, color:"#8a9eaa", textAlign:"center", whiteSpace:"nowrap" }}>
                    {j.creadoEn?.toDate ? j.creadoEn.toDate().toLocaleDateString("es-AR") : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPaginas > 1 && (
        <div style={{ display:"flex", justifyContent:"center", gap:8, marginTop:"1rem" }}>
          <button style={{ background:"none", border:"1px solid #ede5d5", borderRadius:8, padding:"6px 14px", cursor:"pointer", fontSize:13, color: pagina===1 ? "#8a9eaa" : "#1e3a4a" }} onClick={() => setPagina(p => Math.max(1,p-1))} disabled={pagina===1}>← Anterior</button>
          <span style={{ fontSize:13, color:"#4a6070", padding:"6px 14px" }}>{pagina} / {totalPaginas}</span>
          <button style={{ background:"none", border:"1px solid #ede5d5", borderRadius:8, padding:"6px 14px", cursor:"pointer", fontSize:13, color: pagina===totalPaginas ? "#8a9eaa" : "#1e3a4a" }} onClick={() => setPagina(p => Math.min(totalPaginas,p+1))} disabled={pagina===totalPaginas}>Siguiente →</button>
        </div>
      )}

      {mostrarReporte && (
        <ModalReporte
          onClose={() => setMostrarReporte(false)}
          torneos={torneos}
          clubes={clubes}
          defaultTorneoId={torneoFiltro}
          defaultClubId={clubFiltro}
          defaultEstado={estadoFiltro}
          defaultCategoria={categoriaFiltro}
        />
      )}

      {/* ─── Modal de detalle (igual en mobile y desktop) ───────────────────── */}
      {jugadorSeleccionado && verHistorial && (
        <HistorialJugador jugador={jugadorSeleccionado} torneos={torneos} clubes={clubes} onClose={() => setVerHistorial(false)} />
      )}

      {jugadorSeleccionado && (
        <div onMouseDown={e => { if (e.target === e.currentTarget && !eliminando) cerrarDetalle(); }}
          style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000, padding:"1rem" }}>
          <div style={{ background:"white", borderRadius:16, width:"100%", maxWidth:600, maxHeight:"90vh", overflowY:"auto" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"1.25rem 1.5rem", borderBottom:"1px solid #ede5d5" }}>
              <div style={{ fontSize:16, fontWeight:600, color:"#1e3a4a", textTransform:"uppercase" }}>{jugadorSeleccionado.apellido}, {jugadorSeleccionado.nombre}</div>
              <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                <button onClick={() => setVerHistorial(true)} title="Historial del jugador"
                  style={{ background:"none", border:"1px solid #c9a84c", borderRadius:6, padding:"3px 10px", fontSize:12, color:"#c9a84c", cursor:"pointer", whiteSpace:"nowrap" }}>
                  <Icono nombre="historial" texto />Historial
                </button>
                <button onClick={cerrarDetalle} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:"#8a9eaa" }}>×</button>
              </div>
            </div>

            <div style={{ padding:"1.5rem" }}>
              <div style={{ display:"flex", gap:16, flexWrap:"wrap", marginBottom:"1rem" }}>
                <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                  <div style={{ fontSize:11, color:"#8a9eaa", fontWeight:600, textTransform:"uppercase" }}>Foto carnet</div>
                  <div style={{ width:120, height:160, borderRadius:8, overflow:"hidden", background:"#f5f0e8", display:"flex", alignItems:"center", justifyContent:"center", border:"1px solid #ede5d5", cursor:"pointer" }}
                    onClick={() => jugadorSeleccionado.fotoCarnetUrl && window.open(jugadorSeleccionado.fotoCarnetUrl, "_blank")}>
                    {jugadorSeleccionado.fotoCarnetUrl ? (
                      <img src={urlVisualizacion(jugadorSeleccionado.fotoCarnetUrl)} style={{ maxWidth:"100%", maxHeight:"100%", objectFit:"contain" }} />
                    ) : <span style={{ fontSize:32 }}><Icono nombre="persona" tam="1em" color="#8a9eaa" /></span>}
                  </div>
                </div>

                <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                  <div style={{ fontSize:11, color:"#8a9eaa", fontWeight:600, textTransform:"uppercase" }}>Foto DNI frente</div>
                  <div style={{ width:254, height:160, borderRadius:8, overflow:"hidden", background:"#f5f0e8", display:"flex", alignItems:"center", justifyContent:"center", border:"1px solid #ede5d5" }}>
                    {jugadorSeleccionado.fotoDniFrente ? (
                      <FotoPrivada jugadorId={jugadorSeleccionado.id} campo="fotoDniFrente" alt="DNI frente" style={{ width:"100%", height:"100%", objectFit:"contain" }} />
                    ) : <span style={{ fontSize:24, color:"#8a9eaa" }}>Sin foto</span>}
                  </div>
                </div>

                <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                  <div style={{ fontSize:11, color:"#8a9eaa", fontWeight:600, textTransform:"uppercase" }}>Foto DNI dorso</div>
                  <div style={{ width:254, height:160, borderRadius:8, overflow:"hidden", background:"#f5f0e8", display:"flex", alignItems:"center", justifyContent:"center", border:"1px solid #ede5d5" }}>
                    {jugadorSeleccionado.fotoDniDorso ? (
                      <FotoPrivada jugadorId={jugadorSeleccionado.id} campo="fotoDniDorso" alt="DNI dorso" style={{ width:"100%", height:"100%", objectFit:"contain" }} />
                    ) : <span style={{ fontSize:24, color:"#8a9eaa" }}>Sin foto</span>}
                  </div>
                </div>
              </div>

              <div style={{ flex:1, minWidth:200 }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
                  <div style={{ fontSize:11, color:"#8a9eaa", fontWeight:600, textTransform:"uppercase" }}>Datos</div>
                  <button onClick={() => { setEditando(!editando); setDatosEdit({ apellido:jugadorSeleccionado.apellido, nombre:jugadorSeleccionado.nombre, dni:jugadorSeleccionado.dni, fechaNacimiento:jugadorSeleccionado.fechaNacimiento, categoria:jugadorSeleccionado.categoria }); }}
                    style={{ background:"none", border:"1px solid #c9a84c", borderRadius:6, padding:"3px 10px", fontSize:11, color:"#c9a84c", cursor:"pointer" }}>
                    {editando ? "Cancelar" : <><Icono nombre="lapiz" texto />Editar</>}
                  </button>
                </div>
                {!editando ? (
                  <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                    {[
                      { label:"Apellido", val:jugadorSeleccionado.apellido },
                      { label:"Nombre", val:jugadorSeleccionado.nombre },
                      { label:"DNI", val:jugadorSeleccionado.dni },
                      { label:"Fecha nac.", val: jugadorSeleccionado.fechaNacimiento ? jugadorSeleccionado.fechaNacimiento.split("-").reverse().join("/") : "—" },
                      { label:"Categoría", val:jugadorSeleccionado.categoria },
                      { label:"Club", val:getNombreClub(jugadorSeleccionado.clubId) },
                      { label:"Inscripto", val: jugadorSeleccionado.creadoEn?.toDate ? jugadorSeleccionado.creadoEn.toDate().toLocaleDateString("es-AR") : "—" },
                      ...(esIncorporacion(jugadorSeleccionado, torneos.find(t => t.id === jugadorSeleccionado.torneoId)) ? [{ label:"Mitad de año", val:"Incorporación" }] : []),
                    ].map(d => (
                      <div key={d.label} style={{ display:"flex", gap:8, fontSize:13 }}>
                        <span style={{ color:"#8a9eaa", width:80 }}>{d.label}</span>
                        <span style={{ fontWeight:600, color:"#1e3a4a", textTransform: ["Apellido","Nombre"].includes(d.label) ? "uppercase" : "none" }}>{d.val}</span>
                      </div>
                    ))}
                    {jugadorSeleccionado.motivoRechazo && (
                      <div style={{ background:"#fdecea", borderRadius:6, padding:"6px 10px", fontSize:12, color:"#c0392b", marginTop:4 }}>
                        Motivo rechazo: {jugadorSeleccionado.motivoRechazo}
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
                    {[
                      { label:"Apellido", key:"apellido" },
                      { label:"Nombre", key:"nombre" },
                      { label:"DNI", key:"dni" },
                    ].map(d => (
                      <div key={d.key}>
                        <label style={{ fontSize:11, color:"#8a9eaa", display:"block", marginBottom:2 }}>{d.label}</label>
                        <input style={{ width:"100%", padding:"7px 10px", border:"1.5px solid #ede5d5", borderRadius:8, fontSize:13, outline:"none", boxSizing:"border-box" }}
                          value={datosEdit[d.key] || ""} onChange={e => setDatosEdit({...datosEdit, [d.key]: e.target.value})} />
                      </div>
                    ))}
                    <div>
                      <label style={{ fontSize:11, color:"#8a9eaa", display:"block", marginBottom:2 }}>Fecha nac.</label>
                      <input type="date" style={{ width:"100%", padding:"7px 10px", border:"1.5px solid #ede5d5", borderRadius:8, fontSize:13, outline:"none", boxSizing:"border-box" }}
                        value={datosEdit.fechaNacimiento || ""} onChange={e => setDatosEdit({...datosEdit, fechaNacimiento: e.target.value})} />
                    </div>
                    <div>
                      <label style={{ fontSize:11, color:"#8a9eaa", display:"block", marginBottom:2 }}>Categoría</label>
                      <select style={{ width:"100%", padding:"7px 10px", border:"1.5px solid #ede5d5", borderRadius:8, fontSize:13, outline:"none", background:"white" }}
                        value={datosEdit.categoria || ""} onChange={e => setDatosEdit({...datosEdit, categoria: e.target.value})}>
                        <option value="">— Seleccioná —</option>
                        {categoriasDelTorneo.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <button onClick={guardarEdicion} style={{ background:"#1e3a4a", color:"white", border:"none", borderRadius:8, padding:"8px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                      Guardar cambios
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div style={{ padding:"1rem 1.5rem", borderTop:"1px solid #ede5d5" }}>
              <div style={{ fontSize:12, color:"#8a9eaa", fontWeight:600, textTransform:"uppercase", marginBottom:10 }}>Cambiar estado</div>

              {jugadorSeleccionado.estado === "pendiente" && (
                <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                  <button style={s.btnSm("#1a6e4a")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "habilitado")}>✓ Habilitar</button>
                  <div style={{ display:"flex", gap:6, alignItems:"center", flex:1, minWidth:200 }}>
                    <select style={{ ...s.select, flex:1, fontSize:12, padding:"5px 8px" }} value={motivoRechazo} onChange={e => setMotivoRechazo(e.target.value)}>
                      {motivosRechazo.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                    <button style={s.btnSm("#c0392b")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "rechazado", motivoRechazo)}>✕ Rechazar</button>
                  </div>
                </div>
              )}
              {jugadorSeleccionado.estado === "habilitado" && (
                <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                  <button style={s.btnSm("#c9a84c")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "pendiente")}>Volver a pendiente</button>
                  <div style={{ display:"flex", gap:6, alignItems:"center", flex:1, minWidth:200 }}>
                    <select style={{ ...s.select, flex:1, fontSize:12, padding:"5px 8px" }} value={motivoRechazo} onChange={e => setMotivoRechazo(e.target.value)}>
                      {motivosRechazo.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                    <button style={s.btnSm("#c0392b")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "rechazado", motivoRechazo)}>✕ Rechazar</button>
                  </div>
                </div>
              )}
              {jugadorSeleccionado.estado === "rechazado" && (
                <div style={{ display:"flex", gap:8 }}>
                  <button style={s.btnSm("#1a6e4a")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "habilitado")}>✓ Habilitar</button>
                  <button style={s.btnSm("#c9a84c")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "pendiente")}>Volver a pendiente</button>
                </div>
              )}
              {jugadorSeleccionado.estado === "baja_solicitada" && (
                <div style={{ display:"flex", gap:8 }}>
                  <button style={s.btnSm("#1a6e4a")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "habilitado")}>Denegar baja</button>
                  <button style={s.btnSm("#8a9eaa")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "inactivo")}>Confirmar baja</button>
                </div>
              )}
              {jugadorSeleccionado.estado === "inactivo" && (
                <div style={{ display:"flex", gap:8 }}>
                  <button style={s.btnSm("#1a6e4a")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "habilitado")}>✓ Reactivar</button>
                  <button style={s.btnSm("#c9a84c")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "pendiente")}>Volver a pendiente</button>
                </div>
              )}
              {jugadorSeleccionado.estado === "reactivacion_solicitada" && (
                <div style={{ display:"flex", gap:8 }}>
                  <button style={s.btnSm("#1a6e4a")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "habilitado")}>✓ Aprobar reactivación</button>
                  <button style={s.btnSm("#c0392b")} onClick={() => cambiarEstado(jugadorSeleccionado.id, "inactivo")}>✕ Rechazar reactivación</button>
                </div>
              )}
            </div>

            {/* Zona de eliminación */}
            <div style={{ padding:"1rem 1.5rem 1.5rem", borderTop:"1px solid #ede5d5" }}>
              {!confirmandoEliminar ? (
                <button
                  onClick={() => setConfirmandoEliminar(true)}
                  style={{ background:"none", border:"1.5px solid #c0392b", borderRadius:8, padding:"8px 16px", color:"#c0392b", fontSize:13, fontWeight:600, cursor:"pointer" }}
                >
                  <Icono nombre="basura" texto />Eliminar jugador
                </button>
              ) : (
                <div style={{ background:"#fdecea", borderRadius:10, padding:"14px 16px" }}>
                  <div style={{ fontSize:13, color:"#c0392b", fontWeight:600, marginBottom:4 }}>
                    ¿Eliminar a <span style={{ textTransform:"uppercase" }}>{jugadorSeleccionado.apellido} {jugadorSeleccionado.nombre}</span>?
                  </div>
                  <div style={{ fontSize:12, color:"#c0392b", marginBottom:12 }}>
                    Esta acción no se puede deshacer. Sus fotos van a la papelera de Drive.
                  </div>
                  {["habilitado", "inactivo", "baja_solicitada", "reactivacion_solicitada"].includes(jugadorSeleccionado.estado) && (
                    <div style={{ fontSize:12, color:"#7a5c00", background:"#fff8e1", border:"1px solid #f0c040", borderRadius:8, padding:"8px 12px", marginBottom:12 }}>
                      <Icono nombre="alerta" texto />Si lo eliminás, va a poder ficharse en cualquier club, aunque el torneo no permita pases. Si se fue del club, usá la baja (estado inactivo).
                    </div>
                  )}
                  <div style={{ display:"flex", gap:8 }}>
                    <button
                      onClick={() => setConfirmandoEliminar(false)}
                      disabled={eliminando}
                      style={{ background:"white", border:"1.5px solid #ede5d5", borderRadius:8, padding:"7px 16px", fontSize:13, fontWeight:600, cursor:"pointer", color:"#4a6070" }}
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={eliminarJugador}
                      disabled={eliminando}
                      style={{ background:"#c0392b", border:"none", borderRadius:8, padding:"7px 16px", fontSize:13, fontWeight:600, cursor:"pointer", color:"white", opacity: eliminando ? 0.7 : 1 }}
                    >
                      {eliminando ? "Eliminando..." : "Sí, eliminar"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
