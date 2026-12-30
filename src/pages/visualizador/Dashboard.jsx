import { useState, useEffect } from "react";
import { auth, db } from "../../firebase";
import { signOut } from "firebase/auth";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { collection, getDocs, doc, getDoc, query, where } from "firebase/firestore";
import { coincide, ordenarPorNombre } from "../../utils/texto";
import { ordenarNombresCategorias } from "../../utils/categorias";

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
import { urlVisualizacion } from "../../utils/drive";
import FotoPrivada from "../../components/FotoPrivada";
import CarnetViz from "./CarnetViz";
import ListaClubes, { Buscador } from "../../components/ListaClubes";
import Icono from "../../components/Icono";

const ESTADO_INFO = {
  pendiente:       { bg:"#fff8e1", color:"#c9a84c", icono:"reloj", texto:"Pendiente" },
  habilitado:      { bg:"#e8f5ee", color:"#1a6e4a", icono:"ok", texto:"Habilitado" },
  rechazado:       { bg:"#fdecea", color:"#c0392b", icono:"mal", texto:"Rechazado" },
  baja_solicitada: { bg:"#f5f0e8", color:"#8a9eaa", icono:"personaMenos", texto:"Baja solicitada" },
  inactivo:        { bg:"#f5f0e8", color:"#444",    icono:"prohibido", texto:"Inactivo" },
  reactivacion_solicitada: { bg:"#e8f0fe", color:"#2563eb", icono:"actualizar", texto:"Reactivación" },
};

export default function VisualizadorDashboard() {
  const { userData } = useAuth();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [tab, setTab] = useState("jugadores");
  const [torneoNombre, setTorneoNombre] = useState("");
  const [torneoVenceAnio, setTorneoVenceAnio] = useState("");
  const [jugadores, setJugadores] = useState([]);
  const [clubes, setClubes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [club, setClub] = useState(null); // equipo elegido; null = pantalla para elegir
  const [filtroCategoria, setFiltroCategoria] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [error, setError] = useState("");
  const [jugadorModal, setJugadorModal] = useState(null);

  useEffect(() => { if (userData?.torneoId) cargarDatos().catch(e => { setError("No se pudieron cargar los datos: " + e.message); setLoading(false); }); }, [userData]);

  async function cargarDatos() {
    setLoading(true);

    const torneoSnap = await getDoc(doc(db, "torneos_carnet", userData.torneoId));
    if (torneoSnap.exists()) { setTorneoNombre(torneoSnap.data().nombre); setTorneoVenceAnio(torneoSnap.data().carnetVenceAnio || ""); }

    const snapClubes = await getDocs(query(collection(db, "clubes_carnet"), where("torneoId", "==", userData.torneoId)));
    setClubes(ordenarPorNombre(snapClubes.docs.map(d => ({ id:d.id, ...d.data() }))));

    const estadosVisibles = userData.estadosVisibles || [];
    if (estadosVisibles.length > 0) {
      const snap = await getDocs(query(
        collection(db, "jugadores_carnet"),
        where("torneoId", "==", userData.torneoId),
        where("estado", "in", estadosVisibles)
      ));
      setJugadores(snap.docs.map(d => ({ id:d.id, ...d.data() })).sort((a, b) => `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`)));
    } else {
      setJugadores([]);
    }
    setLoading(false);
  }

  async function handleLogout() {
    await signOut(auth);
    navigate("/login");
  }

  function getNombreClub(clubId) {
    return clubes.find(c => c.uid === clubId)?.nombre || "—";
  }

  function elegirClub(c) {
    setClub(c); setTab("jugadores");
    setBusqueda(""); setFiltroCategoria(""); setFiltroEstado("");
    window.scrollTo(0, 0);
  }

  const esDe = (j, texto) => coincide(`${j.apellido} ${j.nombre} ${j.dni}`, texto.replace(/(\d)\.(?=\d)/g, "$1"));

  const modal = jugadorModal && (
    <ModalJugador
      jugador={jugadorModal}
      clubNombre={getNombreClub(jugadorModal.clubId)}
      verDni={userData?.verDni !== false}
      onClose={() => setJugadorModal(null)}
    />
  );

  if (club && tab === "carnets") return (
    <CarnetViz club={club} torneoNombre={torneoNombre} torneoVenceAnio={torneoVenceAnio} onVolver={() => setTab("jugadores")} />
  );

  // ---------- Elegir el equipo ----------
  if (!club) {
    const texto = busqueda.trim();
    const equipos = clubes.filter(c => coincide(c.nombre, busqueda));
    // Con el DNI o el nombre se encuentra a un jugador sin saber de qué equipo es
    const encontrados = texto.length >= 3 ? jugadores.filter(j => esDe(j, texto)) : [];
    const subtitulo = { fontSize:12, fontWeight:600, color:"#8a9eaa", textTransform:"uppercase", letterSpacing:"0.5px", margin:"16px 0 8px" };
    return (
      <div style={{ minHeight:"100vh", background:"#f5f0e8", fontFamily:"sans-serif", paddingBottom:30 }}>
        <div style={{ background:"#1e3a4a", padding:"1rem 1.25rem", display:"flex", alignItems:"center", justifyContent:"space-between", gap:10 }}>
          <div>
            <div style={{ color:"white", fontWeight:600, fontSize:15 }}>{torneoNombre || "App-Carnet"}</div>
            <div style={{ color:"#e8d5a0", fontSize:11 }}>Solo lectura</div>
          </div>
          <button onClick={handleLogout} style={{ background:"none", border:"none", color:"rgba(255,255,255,0.6)", cursor:"pointer", fontSize:13 }}>Salir</button>
        </div>
        <div style={{ padding:"1.25rem", maxWidth:640, margin:"0 auto" }}>
          <div style={{ fontSize:20, fontWeight:600, color:"#1e3a4a", marginBottom:12 }}>¿Qué equipo querés ver?</div>
          <Buscador value={busqueda} onChange={setBusqueda} placeholder="Buscar equipo, jugador o DNI..." />
          {error && <div style={{ background:"#fdecea", color:"#c0392b", borderRadius:10, padding:"10px 14px", fontSize:13, marginTop:12 }}>{error}</div>}
          {loading && <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>Cargando...</div>}
          {!loading && !error && equipos.length === 0 && encontrados.length === 0 && (
            <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem", marginTop:12, background:"white", borderRadius:12, border:"1px solid #ede5d5" }}>
              {texto ? "No hay equipos ni jugadores con ese nombre o DNI." : "Este torneo todavía no tiene equipos."}
            </div>
          )}
          {!loading && equipos.length > 0 && (
            <>
              {encontrados.length > 0 ? <div style={subtitulo}>Equipos</div> : <div style={{ height:12 }} />}
              <ListaClubes clubes={equipos} onElegir={elegirClub} detalle={c => {
                const n = jugadores.filter(j => j.clubId === c.uid).length;
                return `${n} jugador${n === 1 ? "" : "es"}`;
              }} />
            </>
          )}
          {!loading && encontrados.length > 0 && (
            <>
              <div style={subtitulo}>Jugadores ({encontrados.length})</div>
              {encontrados.slice(0, 30).map(j => <FilaJugador key={j.id} jugador={j} clubNombre={getNombreClub(j.clubId)} onClick={() => setJugadorModal(j)} />)}
              {encontrados.length > 30 && <div style={{ fontSize:12, color:"#8a9eaa", textAlign:"center" }}>Se muestran los primeros 30. Escribí un poco más para achicar la lista.</div>}
            </>
          )}
        </div>
        {modal}
      </div>
    );
  }

  // ---------- Jugadores del equipo ----------
  const delClub = jugadores.filter(j => j.clubId === club.uid);
  const estados = Object.keys(ESTADO_INFO).filter(e => delClub.some(j => j.estado === e));
  const conEstado = delClub.filter(j => !filtroEstado || j.estado === filtroEstado);
  const categorias = ordenarNombresCategorias([...new Set(delClub.map(j => j.categoria).filter(Boolean))]);
  const jugadoresFiltrados = conEstado.filter(j => (!filtroCategoria || j.categoria === filtroCategoria) && esDe(j, busqueda));
  const boton = (id, label, n) => {
    const activo = filtroCategoria === id;
    return (
      <button key={id} onClick={() => setFiltroCategoria(id)} aria-pressed={activo}
        style={{ background: activo ? "#c9a84c" : "white", color:"#1e3a4a", border:`1px solid ${activo ? "#c9a84c" : "#ede5d5"}`, borderRadius:20, padding:"9px 15px", fontSize:14, fontWeight: activo ? 700 : 500, cursor:"pointer", whiteSpace:"nowrap", flexShrink:0 }}>
        {label} <span style={{ fontSize:12, fontWeight:400, color: activo ? "#1e3a4a" : "#8a9eaa" }}>{n}</span>
      </button>
    );
  };

  return (
    <div style={{ minHeight:"100vh", background:"#f5f0e8", fontFamily:"sans-serif", paddingBottom:80 }}>
      <div style={{ background:"#1e3a4a", padding:"1rem 1.25rem", display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, position:"sticky", top:0, zIndex:900 }}>
        <div style={{ display:"flex", alignItems:"center", gap:10, minWidth:0 }}>
          {club.logoUrl && <img src={urlVisualizacion(club.logoUrl, 200)} alt="" style={{ width:36, height:36, borderRadius:"50%", objectFit:"cover", background:"white", flexShrink:0 }} />}
          <div style={{ minWidth:0 }}>
            <div style={{ color:"white", fontWeight:600, fontSize:15, overflowWrap:"anywhere" }}>{club.nombre}</div>
            <div style={{ color:"#e8d5a0", fontSize:11 }}>{torneoNombre}</div>
          </div>
        </div>
        <button onClick={() => elegirClub(null)} style={{ background:"#c9a84c", color:"#1e3a4a", border:"none", borderRadius:9, padding:"9px 12px", cursor:"pointer", fontSize:13, fontWeight:700, whiteSpace:"nowrap", flexShrink:0 }}><Icono nombre="escudo" texto />Cambiar equipo</button>
      </div>

      <div style={{ padding:"1rem 1.25rem" }}>
        {categorias.length > 0 && (
          // Celular: una fila que se desliza hasta los bordes. Computadora: en varios renglones.
          <div style={{ display:"flex", gap:8, marginBottom:10, ...(isMobile ? { overflowX:"auto", scrollbarWidth:"none", margin:"0 -1.25rem 10px", padding:"0 1.25rem" } : { flexWrap:"wrap" }) }}>
            {boton("", "Todas", conEstado.length)}
            {categorias.map(c => boton(c, c, conEstado.filter(j => j.categoria === c).length))}
          </div>
        )}
        <div style={{ display:"flex", gap:8, flexDirection: isMobile ? "column" : "row", marginBottom:"0.75rem" }}>
          <Buscador value={busqueda} onChange={setBusqueda} placeholder="Buscar por nombre o DNI..." />
          {estados.length > 1 && (
            <select aria-label="Estado" value={filtroEstado} onChange={e => setFiltroEstado(e.target.value)}
              style={{ padding:"11px 12px", border:"1.5px solid #ede5d5", borderRadius:10, fontSize:14, outline:"none", background:"white", color:"#1a2e38" }}>
              <option value="">Todos los estados</option>
              {estados.map(e => <option key={e} value={e}>{ESTADO_INFO[e].texto} ({delClub.filter(j => j.estado === e).length})</option>)}
            </select>
          )}
        </div>

        {jugadoresFiltrados.length === 0 && (
          <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem", background:"white", borderRadius:12, border:"1px solid #ede5d5" }}>
            {delClub.length === 0 ? "Este equipo todavía no tiene jugadores para mostrar." : "No hay jugadores con ese filtro."}
          </div>
        )}
        {jugadoresFiltrados.map(j => <FilaJugador key={j.id} jugador={j} onClick={() => setJugadorModal(j)} />)}
      </div>

      {userData?.verCarnets && (
        <div style={{ position:"fixed", bottom:0, left:0, right:0, background:"white", borderTop:"1px solid #ede5d5", display:"flex", padding:"8px 0 12px" }}>
          {[{ id:"jugadores", icon:"personas", label:"Jugadores" }, { id:"carnets", icon:"carnet", label:"Carnets" }].map(item => (
            <button key={item.id} onClick={() => setTab(item.id)} style={{ flex:1, display:"flex", flexDirection:"column", alignItems:"center", gap:3, background:"none", border:"none", cursor:"pointer", padding:4 }}>
              <Icono nombre={item.icon} tam={23} style={{ opacity: tab === item.id ? 1 : 0.5 }} />
              <span style={{ fontSize:10, color: tab === item.id ? "#1e3a4a" : "#8a9eaa", fontWeight: tab === item.id ? 600 : 400 }}>{item.label}</span>
            </button>
          ))}
        </div>
      )}

      {modal}
    </div>
  );
}

// clubNombre: solo cuando la lista mezcla equipos
function FilaJugador({ jugador: j, clubNombre, onClick }) {
  const estado = ESTADO_INFO[j.estado] || {};
  return (
    <div onClick={onClick} style={{ background:"white", borderRadius:12, border:"1px solid #ede5d5", padding:"0.875rem", marginBottom:"0.625rem", cursor:"pointer", display:"flex", gap:12, alignItems:"center" }}>
      <div style={{ width:44, height:58, borderRadius:6, overflow:"hidden", background:"#f5f0e8", flexShrink:0, display:"flex", alignItems:"center", justifyContent:"center", border:"1px solid #ede5d5" }}>
        {j.fotoCarnetUrl
          ? <img src={urlVisualizacion(j.fotoCarnetUrl)} alt="" loading="lazy" style={{ width:"100%", height:"100%", objectFit:"cover" }} />
          : <Icono nombre="persona" tam={20} color="#8a9eaa" />}
      </div>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize:14, fontWeight:600, color:"#1e3a4a", overflowWrap:"anywhere", textTransform:"uppercase" }}>{j.apellido}, {j.nombre}</div>
        <div style={{ fontSize:12, color:"#8a9eaa", marginTop:2 }}>DNI {j.dni} · {j.categoria}</div>
        {clubNombre && <div style={{ fontSize:12, color:"#4a6070", marginTop:1 }}>{clubNombre}</div>}
      </div>
      <span style={{ background:estado.bg, color:estado.color, borderRadius:8, padding:"4px 10px", fontSize:11, fontWeight:600, whiteSpace:"nowrap", flexShrink:0 }}>
        {estado.icono && <Icono nombre={estado.icono} texto />}{estado.texto}
      </span>
    </div>
  );
}

function ModalJugador({ jugador, clubNombre, verDni, onClose }) {
  const estado = ESTADO_INFO[jugador.estado] || {};
  useEffect(() => {
    const handler = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", display:"flex", alignItems:"flex-end", justifyContent:"center", zIndex:1000 }}>
      <div style={{ background:"white", borderRadius:"20px 20px 0 0", width:"100%", maxWidth:520, maxHeight:"92vh", overflowY:"auto" }}>
        <div style={{ position:"sticky", top:0, background:"white", padding:"1rem 1.25rem", borderBottom:"1px solid #ede5d5", display:"flex", alignItems:"center", justifyContent:"space-between", borderRadius:"20px 20px 0 0" }}>
          <div style={{ fontSize:16, fontWeight:600, color:"#1e3a4a", textTransform:"uppercase" }}>
            {jugador.apellido}, {jugador.nombre}
          </div>
          <button onClick={onClose} style={{ background:"none", border:"none", fontSize:24, cursor:"pointer", color:"#8a9eaa", lineHeight:1 }}>×</button>
        </div>

        <div style={{ padding:"1.25rem", display:"flex", flexDirection:"column", gap:"1rem" }}>
          <div style={{ display:"flex", justifyContent:"center" }}>
            <div style={{ width:100, height:133, borderRadius:10, overflow:"hidden", background:"#f5f0e8", border:"1px solid #ede5d5", display:"flex", alignItems:"center", justifyContent:"center" }}>
              {jugador.fotoCarnetUrl
                ? <img src={urlVisualizacion(jugador.fotoCarnetUrl, 300)} alt="" style={{ width:"100%", height:"100%", objectFit:"cover" }} />
                : <span style={{ fontSize:36 }}><Icono nombre="persona" tam="1em" color="#8a9eaa" /></span>
              }
            </div>
          </div>

          <div style={{ display:"flex", justifyContent:"center" }}>
            <span style={{ background:estado.bg, color:estado.color, borderRadius:8, padding:"6px 16px", fontSize:12, fontWeight:600 }}>
              {estado.icono && <Icono nombre={estado.icono} texto />}{estado.texto}
            </span>
          </div>

          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
            {[
              { label:"DNI", valor:jugador.dni },
              { label:"Fecha de nacimiento", valor:jugador.fechaNacimiento ? jugador.fechaNacimiento.split("-").reverse().join("/") : "—" },
              { label:"Categoría", valor:jugador.categoria },
              { label:"Club", valor:clubNombre },
            ].map(({ label, valor }) => (
              <div key={label} style={{ background:"#f5f0e8", borderRadius:8, padding:"10px 12px" }}>
                <div style={{ fontSize:10, color:"#8a9eaa", fontWeight:600, textTransform:"uppercase", letterSpacing:"0.5px", marginBottom:4 }}>{label}</div>
                <div style={{ fontSize:13, fontWeight:600, color:"#1e3a4a" }}>{valor || "—"}</div>
              </div>
            ))}
          </div>

          {verDni && (jugador.fotoDniFrente || jugador.fotoDniDorso) && (
            <div>
              <div style={{ fontSize:11, color:"#8a9eaa", fontWeight:600, textTransform:"uppercase", letterSpacing:"0.5px", marginBottom:8 }}>Fotos DNI</div>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
                {jugador.fotoDniFrente && (
                  <div>
                    <div style={{ fontSize:11, color:"#4a6070", marginBottom:4 }}>Frente</div>
                    <FotoPrivada jugadorId={jugador.id} campo="fotoDniFrente" alt="DNI frente" style={{ width:"100%", aspectRatio:"85.6/54", objectFit:"cover", borderRadius:8, border:"1px solid #ede5d5", display:"block" }} />
                  </div>
                )}
                {jugador.fotoDniDorso && (
                  <div>
                    <div style={{ fontSize:11, color:"#4a6070", marginBottom:4 }}>Dorso</div>
                    <FotoPrivada jugadorId={jugador.id} campo="fotoDniDorso" alt="DNI dorso" style={{ width:"100%", aspectRatio:"85.6/54", objectFit:"cover", borderRadius:8, border:"1px solid #ede5d5", display:"block" }} />
                  </div>
                )}
              </div>
            </div>
          )}

          {jugador.motivoRechazo && (
            <div style={{ background:"#fdecea", borderRadius:8, padding:"10px 12px" }}>
              <div style={{ fontSize:10, color:"#c0392b", fontWeight:600, textTransform:"uppercase", marginBottom:4 }}>Motivo de rechazo</div>
              <div style={{ fontSize:13, color:"#c0392b" }}>{jugador.motivoRechazo}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
