import { useState, useEffect, useMemo } from "react";
import { auth, db } from "../../firebase";
import { signOut } from "firebase/auth";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { collection, getDocs, query, where, doc, getDoc } from "firebase/firestore";
import { urlVisualizacion } from "../../utils/drive";
import { usoIncorporaciones, mitadDeAnioActiva } from "../../utils/inscripcion";
import { ordenarCategorias } from "../../utils/categorias";
import Inscripcion from "./Inscripcion";
import MisJugadores from "./MisJugadores";
import Carnets from "./Carnets";
import Verificador from "./Verificador";
import Icono from "../../components/Icono";

// Pantalla de un club. La usa también la liga (pages/liga/Dashboard) para fichar en su nombre:
// en ese caso llega "liga" = { clubId, puede(permiso), onCambiar } y se muestra solo lo permitido.
export default function ClubDashboard({ liga = null }) {
  const [tab, setTab] = useState("inicio");
  const [jugadorAReinscribir, setJugadorAReinscribir] = useState(null);
  const { userData: sesion } = useAuth();
  const clubId = liga ? liga.clubId : sesion?.clubId;
  const userData = useMemo(() => ({ ...sesion, clubId }), [sesion, clubId]);
  const navigate = useNavigate();
  const [stats, setStats] = useState({ total:0, pendientes:0, habilitados:0, rechazados:0, bajas:0 });
  const [torneoNombre, setTorneoNombre] = useState("");
  const [clubData, setClubData] = useState(null);
  const [torneoActivo, setTorneoActivo] = useState(null);
  const [carnetsTorneo, setCarnetsTorneo] = useState(true);
  const [toast, setToast] = useState("");
  const [incorporaciones, setIncorporaciones] = useState([]); // uso por categoría, a mitad de año
  // Carnets: tienen que estar prendidos en el torneo y en el club
  const verCarnets = !liga && carnetsTorneo && clubData?.carnetsActivos !== false;

  // Inscripción: el club, con el torneo abierto o su permiso especial; la liga, según sus permisos
  const abiertaParaClub = torneoActivo === true || clubData?.inscripcionEspecial === true; // también vale para el link público
  const abierta = liga ? torneoActivo === true || liga.puede("cerrada") : abiertaParaClub;
  const puedeInscribir = abierta && (!liga || liga.puede("inscribir"));
  const puedeEnviarLink = !liga || liga.puede("whatsapp");

  useEffect(() => { cargarDatos(); }, [userData]);

  async function cargarDatos() {
    if (!userData?.clubId) return;
    let torneo = null;
    const snapClub = await getDocs(query(collection(db, "clubes_carnet"), where("uid", "==", userData.clubId)));
    if (!snapClub.empty) {
      const club = snapClub.docs[0].data();
      setClubData(club);
      if (club.torneoId) {
        const torneoSnap = await getDoc(doc(db, "torneos_carnet", club.torneoId));
        if (torneoSnap.exists()) {
          torneo = torneoSnap.data();
          setTorneoActivo(torneoSnap.data().estado === "activo");
          setTorneoNombre(torneoSnap.data().nombre || "");
          setCarnetsTorneo(torneoSnap.data().carnetsActivos !== false);
        }
      }
    }
    const torneoActualId = snapClub.empty ? null : snapClub.docs[0].data().torneoId;
    // Solo los jugadores del torneo actual del club (no los de ediciones anteriores)
    const snap = await getDocs(query(collection(db, "jugadores_carnet"), where("clubId", "==", userData.clubId),
      ...(torneoActualId ? [where("torneoId", "==", torneoActualId)] : [])));
    const jugadores = snap.docs.map(d => ({ id:d.id, ...d.data() }));
    setStats({
      total: jugadores.length,
      pendientes: jugadores.filter(j => j.estado === "pendiente").length,
      habilitados: jugadores.filter(j => j.estado === "habilitado").length,
      rechazados: jugadores.filter(j => j.estado === "rechazado").length,
      // Los que no entran en las otras tarjetas, para que cierre el total
      bajas: jugadores.filter(j => ["baja_solicitada", "inactivo", "reactivacion_solicitada"].includes(j.estado)).length,
    });
    if (mitadDeAnioActiva(torneo)) {
      const ids = (torneo.categorias || []).map(c => typeof c === "string" ? c : c.id);
      const snapCats = await getDocs(collection(db, "categorias_carnet"));
      const categorias = ordenarCategorias(snapCats.docs.map(d => ({ id:d.id, ...d.data() })).filter(c => ids.includes(c.id)));
      setIncorporaciones(usoIncorporaciones({ torneo, categorias, clubId: userData.clubId, jugadores }).filter(c => c.max > 0));
    } else setIncorporaciones([]);
  }

  function mostrarToast(msg) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  function cambiarEquipo() {
    if (tab === "inscripcion" && !confirm("¿Cambiar de equipo?\n\nSi estabas cargando un jugador, se pierde lo que no confirmaste.")) return;
    liga.onCambiar();
  }

  async function handleLogout() {
    await signOut(auth);
    navigate("/login");
  }

  function handleReinscribir(jugador) {
    setJugadorAReinscribir(jugador);
    setTab("inscripcion");
  }

  return (
    <div style={{ minHeight:"100vh", background:"#f5f0e8", fontFamily:"sans-serif", paddingBottom:80 }}>

      {tab !== "carnets" && (
        <div style={{ background:"#1e3a4a", padding:"1rem 1.25rem", display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, ...(liga ? { position:"sticky", top:0, zIndex:900 } : {}) }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, minWidth:0 }}>
            {clubData?.logoUrl ? (
              <img src={urlVisualizacion(clubData.logoUrl, 200)} style={{ width:36, height:36, borderRadius:"50%", objectFit:"cover", flexShrink:0 }} />
            ) : (
              <div style={{ width:36, height:36, background:"#e8d5a0", borderRadius:9, display:"flex", alignItems:"center", justifyContent:"center", fontSize:18 }}>⚽</div>
            )}
            {liga ? (
              <div style={{ minWidth:0 }}>
                <div style={{ color:"#e8d5a0", fontSize:11 }}>Fichando para</div>
                <div style={{ color:"white", fontWeight:600, fontSize:15, overflowWrap:"anywhere" }}>{clubData?.nombre || "..."}</div>
              </div>
            ) : (
              <div>
                <div style={{ color:"white", fontWeight:600, fontSize:15 }}>{clubData?.nombre || "Mi Club"}</div>
                <div style={{ color:"#e8d5a0", fontSize:11 }}>App-Carnet</div>
              </div>
            )}
          </div>
          {liga ? (
            <button onClick={cambiarEquipo} style={{ background:"#c9a84c", color:"#1e3a4a", border:"none", borderRadius:9, padding:"9px 12px", cursor:"pointer", fontSize:13, fontWeight:700, whiteSpace:"nowrap", flexShrink:0 }}><Icono nombre="escudo" texto />Cambiar equipo</button>
          ) : <button onClick={handleLogout} style={{ background:"none", border:"none", color:"rgba(255,255,255,0.6)", cursor:"pointer", fontSize:13 }}>Salir</button>}
        </div>
      )}

      <div style={{ padding: tab === "carnets" ? 0 : "1.25rem" }}>
        {tab === "inicio" && (
          <div>
            {clubData && torneoActivo !== null && (
              <div style={{ background:"white", borderRadius:12, padding:"12px 14px", border:"1px solid #ede5d5", marginBottom:10, display:"flex", justifyContent:"space-between", alignItems:"center", gap:10 }}>
                <div style={{ minWidth:0 }}>
                  <div style={{ fontSize:11, color:"#8a9eaa", textTransform:"uppercase", letterSpacing:"0.6px" }}>Torneo</div>
                  <div style={{ fontSize:15, fontWeight:600, color:"#1e3a4a" }}>{torneoNombre || "—"}</div>
                </div>
                <span style={{ background: abierta ? "#e8f5ee" : "#fdecea", color: abierta ? "#1a6e4a" : "#c0392b", borderRadius:8, padding:"5px 10px", fontSize:12, fontWeight:600, whiteSpace:"nowrap" }}>
                  {abierta ? (torneoActivo ? <><Icono nombre="ok" texto />Inscripción abierta</> : <><Icono nombre="ok" texto />Inscripción especial</>) : <><Icono nombre="candado" texto />Inscripción cerrada</>}
                </span>
              </div>
            )}
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:"1.25rem" }}>
              {[
                { label:"Total inscriptos", valor:stats.total, color:"#1e3a4a", ancho:true },
                { label:"Habilitados", valor:stats.habilitados, color:"#1a6e4a" },
                { label:"Pendientes", valor:stats.pendientes, color:"#c9a84c" },
                { label:"Rechazados", valor:stats.rechazados, color:"#c0392b" },
                { label:"Bajas / inactivos", valor:stats.bajas, color:"#8a9eaa" },
              ].map(s => (
                <div key={s.label} style={{ background:"white", borderRadius:12, padding:"1rem", border:"1px solid #ede5d5", gridColumn: s.ancho ? "1 / -1" : undefined }}>
                  <div style={{ fontSize:28, fontWeight:600, color:s.color }}>{s.valor}</div>
                  <div style={{ fontSize:12, color:"#8a9eaa" }}>{s.label}</div>
                </div>
              ))}
            </div>
            {abierta && incorporaciones.length > 0 && (
              <div style={{ background:"white", borderRadius:12, padding:"12px 14px", border:"1px solid #ede5d5", marginBottom:"1.25rem" }}>
                <div style={{ fontSize:13, fontWeight:600, color:"#1e3a4a" }}><Icono nombre="personaMas" texto color="#a8842c" />Incorporaciones de mitad de año</div>
                <div style={{ fontSize:12, color:"#8a9eaa", margin:"2px 0 10px" }}>{liga ? "Las que usó el club" : "Las que usaste"} en cada categoría. Las bajas no devuelven el lugar.</div>
                <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                  {incorporaciones.map(c => {
                    const agotada = c.usadas >= c.max;
                    return (
                      <span key={c.id} style={{ background: agotada ? "#fdecea" : "#f5f0e8", color: agotada ? "#c0392b" : "#4a6070", borderRadius:8, padding:"5px 10px", fontSize:12 }}>
                        <strong>{c.nombre}</strong> · {c.usadas} de {c.max}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
            {puedeInscribir && (
              <button onClick={() => { setJugadorAReinscribir(null); setTab("inscripcion"); }} style={{ width:"100%", background:"#1e3a4a", color:"white", border:"none", borderRadius:14, padding:"16px", fontSize:16, fontWeight:600, cursor:"pointer", marginBottom:"1rem", display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
                <span style={{ fontSize:20 }}>+</span> Inscribir jugador
              </button>
            )}
            <button onClick={() => setTab("jugadores")} style={{ width:"100%", background:"white", color:"#1e3a4a", border:"1.5px solid #1e3a4a", borderRadius:14, padding:"14px", fontSize:15, fontWeight:600, cursor:"pointer", marginBottom:"1rem", display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
              <Icono nombre="personas" texto color="#a8842c" />{liga ? "Ver los jugadores" : "Ver mis jugadores"}
            </button>
            {puedeEnviarLink && <button
              onClick={() => {
                if (!abiertaParaClub) { mostrarToast("La inscripción está cerrada. No se pueden enviar links."); return; }
                const link = `${window.location.origin}/inscribir/${clubData?.uid}/${clubData?.torneoId}`;
                const msg = encodeURIComponent(`Hola! Para inscribirte en *${clubData?.nombre}* usá este link:\n\n${link}`);
                window.open(`https://wa.me/?text=${msg}`, "_blank");
              }}
              style={{ width:"100%", background: abiertaParaClub ? "#25D366" : "#8a9eaa", color:"white", border:"none", borderRadius:14, padding:"14px", fontSize:15, fontWeight:600, cursor:"pointer", marginBottom:"1rem", display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
              <Icono nombre="whatsapp" texto />Compartir link de inscripción
            </button>}
            {verCarnets && (
              <button onClick={() => setTab("carnets")} style={{ width:"100%", background:"#c9a84c", color:"white", border:"none", borderRadius:14, padding:"14px", fontSize:15, fontWeight:600, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
                <Icono nombre="carnet" texto />Carnets digitales
              </button>
            )}
          </div>
        )}

        {tab === "inscripcion" && (
          <Inscripcion
            clubData={clubData}
            userData={userData}
            liga={liga}
            abierta={puedeInscribir}
            jugadorAReinscribir={jugadorAReinscribir}
            onVolver={() => { setTab("inicio"); setJugadorAReinscribir(null); cargarDatos(); }}
          />
        )}

        {tab === "jugadores" && (
          <MisJugadores
            key={tab}
            clubData={clubData}
            userData={userData}
            liga={liga}
            onVolver={() => { setTab("inicio"); cargarDatos(); }}
            onReinscribir={handleReinscribir}
          />
        )}

        {tab === "carnets" && (
          <Carnets userData={userData} onVolver={() => setTab("inicio")} />
        )}

        {tab === "verificar" && (
          <Verificador onVolver={() => setTab("inicio")} />
        )}
      </div>

      {toast && (
        <div style={{ position:"fixed", bottom:90, left:"50%", transform:"translateX(-50%)", background:"#1e3a4a", color:"white", borderRadius:12, padding:"12px 20px", fontSize:13, fontWeight:500, zIndex:2000, maxWidth:"90vw", textAlign:"center", boxShadow:"0 4px 16px rgba(0,0,0,0.2)" }}>
          {toast}
        </div>
      )}

      {tab !== "carnets" && (
        <div style={{ position:"fixed", bottom:0, left:0, right:0, background:"white", borderTop:"1px solid #ede5d5", display:"flex", padding:"8px 0 12px" }}>
          {[
            { id:"inicio", icon:"casa", label:"Inicio" },
            ...(puedeInscribir ? [{ id:"inscripcion", icon:"personaMas", label:"Inscribir" }] : []),
            { id:"jugadores", icon:"personas", label:"Jugadores" },
            ...(verCarnets ? [{ id:"carnets", icon:"carnet", label:"Carnets" }] : []),
            ...(liga ? [] : [{ id:"verificar", icon:"qr", label:"Verificar" }]),
          ].map(item => (
            <button key={item.id} onClick={() => { if(item.id === "inscripcion") setJugadorAReinscribir(null); setTab(item.id); }} style={{ flex:1, display:"flex", flexDirection:"column", alignItems:"center", gap:3, background:"none", border:"none", cursor:"pointer", padding:4 }}>
              <Icono nombre={item.icon} tam={23} style={{ opacity: tab === item.id ? 1 : 0.5 }} />
              <span style={{ fontSize:10, color: tab === item.id ? "#1e3a4a" : "#8a9eaa", fontWeight: tab === item.id ? 600 : 400 }}>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
