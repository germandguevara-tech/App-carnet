import { useState, useEffect, useRef } from "react";
import { db } from "../../firebase";
import { collection, getDocs, query, where, doc, getDoc, updateDoc, deleteDoc, limit } from "firebase/firestore";
import { urlVisualizacion, eliminarArchivosDeDrive } from "../../utils/drive";
import { verificarReactivacion } from "../../utils/inscripcion";
import { ordenarNombresCategorias } from "../../utils/categorias";
import { firmaLiga } from "../../utils/permisosLiga";
import Icono from "../../components/Icono";

const ESTADO_INFO = {
  pendiente: { bg:"#fff8e1", color:"#c9a84c", icono:"reloj", texto:"Pendiente", label:"Pendiente" },
  habilitado: { bg:"#e8f5ee", color:"#1a6e4a", icono:"ok", texto:"Habilitado", label:"Habilitado" },
  rechazado: { bg:"#fdecea", color:"#c0392b", icono:"mal", texto:"Rechazado", label:"Rechazado" },
  baja_solicitada: { bg:"#f5f0e8", color:"#8a9eaa", icono:"personaMenos", texto:"Baja solicitada", label:"Baja solicitada" },
  inactivo: { bg:"#f5f0e8", color:"#444", icono:"prohibido", texto:"Inactivo", label:"Inactivo" },
  reactivacion_solicitada: { bg:"#e8f0ff", color:"#2563eb", icono:"actualizar", texto:"Reactivación solicitada", label:"Reactivación" },
};

const btnBorde = (color) => ({ background:"none", border:`1px solid ${color}`, color, borderRadius:8, padding:"6px 12px", fontSize:11, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" });
const btnLleno = (bg) => ({ background:bg, color:"white", border:"none", borderRadius:8, padding:"6px 12px", fontSize:11, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" });

// Tilde dorado: a este jugador lo fichó la liga, no el club
function TildeLiga() {
  return (
    <span role="img" aria-label="Fichado por la Liga" title="Fichado por la Liga"
      style={{ display:"inline-flex", alignItems:"center", justifyContent:"center", width:16, height:16, borderRadius:"50%", background:"#c9a84c", verticalAlign:"-3px", margin:"0 2px" }}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5l9 -10" /></svg>
    </span>
  );
}

// El tilde va pegado a la última palabra, para que no quede solo en otro renglón
function NombreConTilde({ texto }) {
  const corte = texto.trim().lastIndexOf(" ") + 1;
  return <>{texto.slice(0, corte)}<span style={{ whiteSpace:"nowrap" }}>{texto.slice(corte)} <TildeLiga /></span></>;
}

export default function MisJugadores({ userData, clubData, liga = null, onVolver, onReinscribir }) {
  const [jugadores, setJugadores] = useState([]);
  const [categoriasTodas, setCategoriasTodas] = useState([]);
  const [inscripcionActiva, setInscripcionActiva] = useState(false);
  const [filtroEstado, setFiltroEstado] = useState("");
  const [filtroCategoria, setFiltroCategoria] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [loading, setLoading] = useState(true);
  const [ocupadoId, setOcupadoId] = useState(null);
  const [linkSirve, setLinkSirve] = useState(false); // el formulario público está abierto para este club
  const inscripcionVerificada = useRef(false);
  // El club puede todo; la liga, solo lo que tiene permitido
  const puede = permiso => !liga || liga.puede(permiso);
  const firma = liga ? firmaLiga(userData.uid) : {};

  useEffect(() => {
    if (!userData?.clubId) return;
    if (inscripcionVerificada.current) return;
    if (!clubData?.torneoId) {
      // Todavía no llegó el torneo del club: se carga igual y se vuelve a revisar cuando llegue
      cargarJugadores(false);
      return;
    }
    inscripcionVerificada.current = true;
    verificarTorneoYCargar(clubData);
  }, [userData?.clubId, clubData?.torneoId]);

  async function verificarTorneoYCargar(clubSnapshot) {
    try {
      const torneoSnap = await getDoc(doc(db, "torneos_carnet", clubSnapshot.torneoId));
      const torneoAbierto = torneoSnap.exists() && torneoSnap.data().estado === "activo";
      const paraElClub = torneoAbierto || clubSnapshot.inscripcionEspecial === true;
      setLinkSirve(paraElClub);
      const activa = liga ? torneoAbierto || liga.puede("cerrada") : paraElClub;
      cargarJugadores(activa);
    } catch {
      cargarJugadores(false);
    }
  }

  async function cargarJugadores(activa) {
    setLoading(true);
    setInscripcionActiva(activa);
    const [snap, snapCats] = await Promise.all([
      getDocs(query(collection(db, "jugadores_carnet"), where("clubId", "==", userData.clubId))),
      getDocs(collection(db, "categorias_carnet")),
    ]);
    const cats = snapCats.docs.map(d => d.data());
    setCategoriasTodas(cats);
    let lista = snap.docs.map(d => ({ id:d.id, ...d.data() }));
    // Solo los jugadores del torneo actual del club (no los de ediciones anteriores)
    if (clubData?.torneoId) lista = lista.filter(j => j.torneoId === clubData.torneoId);
    // Orden: por categoría (como en el panel) y después por apellido
    const orden = ordenarNombresCategorias([...new Set(lista.map(j => j.categoria).filter(Boolean))], cats);
    lista.sort((a, b) => {
      const ca = orden.indexOf(a.categoria), cb = orden.indexOf(b.categoria);
      return (ca === -1 ? 999 : ca) - (cb === -1 ? 999 : cb)
        || `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`);
    });
    setJugadores(lista);
    setLoading(false);
  }

  async function cambiarEstado(j, estado, pregunta) {
    if (pregunta && !confirm(pregunta)) return;
    setOcupadoId(j.id);
    try {
      await updateDoc(doc(db, "jugadores_carnet", j.id), { estado, ...firma });
      await cargarJugadores(inscripcionActiva);
    } catch (err) {
      alert("No se pudo hacer el cambio: " + err.message);
    }
    setOcupadoId(null);
  }

  async function solicitarReactivacion(j) {
    setOcupadoId(j.id);
    try {
      const errores = await verificarReactivacion(j, !liga);
      if (errores.length > 0) {
        alert(`No se puede solicitar la reactivación:\n\n• ${errores.join("\n• ")}`);
        return;
      }
      await updateDoc(doc(db, "jugadores_carnet", j.id), { estado:"reactivacion_solicitada", ...firma });
      await cargarJugadores(inscripcionActiva);
    } catch (err) {
      alert("Error al solicitar la reactivación: " + err.message);
    } finally {
      setOcupadoId(null);
    }
  }

  // El club puede eliminar una inscripción pendiente (por ejemplo, si cargó una foto mal)
  async function eliminarPendiente(j) {
    if (!confirm(`¿Eliminar la inscripción de ${j.apellido}, ${j.nombre}?\n\nSe borran sus datos y sus fotos. Después lo podés volver a inscribir.`)) return;
    setOcupadoId(j.id);
    try {
      await deleteDoc(doc(db, "jugadores_carnet", j.id));
      // Las fotos van a la papelera de Drive, salvo que otro registro las use
      const fotos = [["fotoCarnetUrl", j.fotoCarnetUrl], ["fotoDniFrente", j.fotoDniFrente], ["fotoDniDorso", j.fotoDniDorso]].filter(([, url]) => url);
      const libres = [];
      for (const [campo, url] of fotos) {
        const otros = await getDocs(query(collection(db, "jugadores_carnet"), where(campo, "==", url), limit(1)));
        if (otros.empty) libres.push(url);
      }
      await eliminarArchivosDeDrive(libres);
      await cargarJugadores(inscripcionActiva);
    } catch (err) {
      alert("No se pudo eliminar: " + err.message);
    }
    setOcupadoId(null);
  }

  // Con la inscripción cerrada, el club solo ve a los habilitados
  const jugadoresVisibles = inscripcionActiva ? jugadores : jugadores.filter(j => j.estado === "habilitado");
  const categorias = ordenarNombresCategorias([...new Set(jugadoresVisibles.map(j => j.categoria).filter(Boolean))], categoriasTodas);
  const conteos = jugadoresVisibles.reduce((acc, j) => { acc[j.estado] = (acc[j.estado] || 0) + 1; return acc; }, {});

  const jugadoresFiltrados = jugadoresVisibles.filter(j => {
    const coincideEstado = filtroEstado ? j.estado === filtroEstado : true;
    const coincideCategoria = filtroCategoria ? j.categoria === filtroCategoria : true;
    const coincideBusqueda = busqueda ? `${j.apellido} ${j.nombre} ${j.dni}`.toLowerCase().includes(busqueda.toLowerCase()) : true;
    return coincideEstado && coincideCategoria && coincideBusqueda;
  });

  const selectStyle = { flex:1, minWidth:0, padding:"10px 12px", border:"1.5px solid #ede5d5", borderRadius:10, fontSize:13, outline:"none", background:"white" };

  return (
    <div>
      <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:"1.25rem" }}>
        <button onClick={onVolver} style={{ background:"none", border:"none", fontSize:20, cursor:"pointer", color:"#1e3a4a" }}>←</button>
        <div style={{ fontSize:18, fontWeight:600, color:"#1e3a4a" }}>{liga ? "Jugadores del club" : "Mis jugadores"}</div>
      </div>

      <div style={{ display:"flex", flexDirection:"column", gap:8, marginBottom:"1rem" }}>
        <input style={{ width:"100%", padding:"10px 14px", border:"1.5px solid #ede5d5", borderRadius:10, fontSize:14, outline:"none", boxSizing:"border-box" }}
          placeholder="Buscar por nombre o DNI..." value={busqueda} onChange={e => setBusqueda(e.target.value)} />
        <div style={{ display:"flex", gap:8 }}>
          {inscripcionActiva && (
            <select style={selectStyle} value={filtroEstado} onChange={e => setFiltroEstado(e.target.value)}>
              <option value="">Todos los estados ({jugadoresVisibles.length})</option>
              {Object.entries(ESTADO_INFO).map(([id, e]) => (
                <option key={id} value={id}>{e.label} ({conteos[id] || 0})</option>
              ))}
            </select>
          )}
          <select style={selectStyle} value={filtroCategoria} onChange={e => setFiltroCategoria(e.target.value)}>
            <option value="">Todas las categorías</option>
            {categorias.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </div>

      {!inscripcionActiva && !loading && (
        <div style={{ background:"#fdecea", border:"1.5px solid #c0392b", borderRadius:10, padding:"10px 14px", fontSize:13, color:"#c0392b", marginBottom:"1rem" }}>
          <Icono nombre="candado" texto />La inscripción está cerrada. Solo se muestran los jugadores habilitados y no se pueden hacer cambios.
        </div>
      )}

      {loading && <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>Cargando...</div>}
      {!loading && jugadoresFiltrados.length === 0 && (
        <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem", background:"white", borderRadius:12, border:"1px solid #ede5d5" }}>
          {jugadoresVisibles.length === 0
            ? (inscripcionActiva ? (liga ? "El club todavía no tiene jugadores inscriptos." : "Todavía no inscribiste jugadores.") : "No hay jugadores habilitados.")
            : "No hay jugadores con ese filtro."}
        </div>
      )}

      {!loading && jugadoresFiltrados.some(j => j.fichadoPorLiga) && (
        <div style={{ fontSize:12, color:"#8a9eaa", marginBottom:10 }}><TildeLiga /> Fichado por la Liga</div>
      )}

      {!loading && jugadoresFiltrados.map(j => {
        const estado = ESTADO_INFO[j.estado] || ESTADO_INFO.pendiente;
        const ocupado = ocupadoId === j.id;
        return (
          <div key={j.id} style={{ background:"white", borderRadius:12, border:"1px solid #ede5d5", padding:"1rem", marginBottom:"0.75rem", opacity: ocupado ? 0.6 : 1 }}>
            <div style={{ display:"flex", gap:12, alignItems:"flex-start" }}>
              <div style={{ width:50, height:67, borderRadius:6, overflow:"hidden", background:"#f5f0e8", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, border:"1px solid #ede5d5" }}>
                {j.fotoCarnetUrl ? <img src={urlVisualizacion(j.fotoCarnetUrl)} alt="carnet" style={{ width:"100%", height:"100%", objectFit:"cover" }} /> : <span style={{ fontSize:20 }}><Icono nombre="persona" tam="1em" color="#8a9eaa" /></span>}
              </div>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:15, fontWeight:600, color:"#1e3a4a", textTransform:"uppercase" }}>{j.fichadoPorLiga ? <NombreConTilde texto={`${j.apellido}, ${j.nombre}`} /> : `${j.apellido}, ${j.nombre}`}</div>
                <div style={{ fontSize:12, color:"#8a9eaa", marginTop:2 }}>DNI: {j.dni} · Nac: {j.fechaNacimiento ? j.fechaNacimiento.split("-").reverse().join("/") : "—"}</div>
                <div style={{ fontSize:12, color:"#4a6070", marginTop:2 }}>Categoría: {j.categoria || "—"}</div>
                {j.estado === "rechazado" && j.motivoRechazo && (
                  <div style={{ fontSize:12, color:"#c0392b", marginTop:6, background:"#fdecea", borderRadius:6, padding:"4px 8px" }}>
                    Motivo: {j.motivoRechazo}
                  </div>
                )}
              </div>
              <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:6 }}>
                <span style={{ background:estado.bg, color:estado.color, borderRadius:8, padding:"4px 10px", fontSize:11, fontWeight:600, whiteSpace:"nowrap" }}>
                  {estado.icono && <Icono nombre={estado.icono} texto />}{estado.texto}
                </span>
                {!liga && inscripcionActiva && j.estado === "pendiente" && (
                  <button onClick={() => eliminarPendiente(j)} disabled={ocupado} style={btnBorde("#c0392b")}>
                    {ocupado ? "Eliminando..." : <><Icono nombre="basura" texto />Eliminar</>}
                  </button>
                )}
                {inscripcionActiva && j.estado === "rechazado" && (
                  <>
                    {puede("inscribir") && <button onClick={() => onReinscribir(j)} style={btnLleno("#1e3a4a")}><Icono nombre="actualizar" texto />Reinscribir</button>}
                    {puede("whatsapp") && linkSirve && <button
                      onClick={() => {
                        const link = `${window.location.origin}/reinscribir/${j.id}`;
                        const msg = encodeURIComponent(`Hola ${j.nombre}, tu inscripción fue rechazada. Por favor completá el formulario para reinscribirte: ${link}`);
                        window.open(`https://wa.me/?text=${msg}`, "_blank");
                      }}
                      style={btnLleno("#25D366")}
                    >
                      <Icono nombre="enviar" texto />Enviar link
                    </button>}
                  </>
                )}
                {puede("bajas") && inscripcionActiva && j.estado === "habilitado" && (
                  <button onClick={() => cambiarEstado(j, "baja_solicitada", "¿Querés solicitar la baja de este jugador?")} disabled={ocupado} style={btnBorde("#c0392b")}>
                    Solicitar baja
                  </button>
                )}
                {puede("bajas") && inscripcionActiva && j.estado === "baja_solicitada" && (
                  <button onClick={() => cambiarEstado(j, "habilitado", "¿Cancelar el pedido de baja? El jugador sigue habilitado.")} disabled={ocupado} style={btnBorde("#4a6070")}>
                    Cancelar pedido
                  </button>
                )}
                {puede("reactivar") && inscripcionActiva && j.estado === "inactivo" && (
                  <button onClick={() => solicitarReactivacion(j)} disabled={ocupado} style={btnLleno("#1e3a4a")}>
                    {ocupado ? "Revisando..." : <><Icono nombre="actualizar" texto />Solicitar reactivación</>}
                  </button>
                )}
                {puede("reactivar") && inscripcionActiva && j.estado === "reactivacion_solicitada" && (
                  <button onClick={() => cambiarEstado(j, "inactivo", "¿Cancelar el pedido de reactivación? El jugador sigue inactivo.")} disabled={ocupado} style={btnBorde("#4a6070")}>
                    Cancelar pedido
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
