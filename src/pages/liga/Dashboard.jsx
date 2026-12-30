import { useState, useEffect, useMemo } from "react";
import { auth, db } from "../../firebase";
import { signOut } from "firebase/auth";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { collection, getDocs, query, where, doc, getDoc } from "firebase/firestore";
import { urlVisualizacion } from "../../utils/drive";
import { ordenarPorNombre } from "../../utils/texto";
import { PERMISOS_LIGA } from "../../utils/permisosLiga";
import ClubDashboard from "../club/Dashboard";
import Icono from "../../components/Icono";

const simple = t => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Usuario Liga: elige el equipo y entra a la pantalla de ese club, con lo que tiene permitido.
export default function LigaDashboard() {
  const { userData } = useAuth();
  const navigate = useNavigate();
  const [torneos, setTorneos] = useState(null); // null = cargando
  const [clubes, setClubes] = useState([]);
  const [torneoId, setTorneoId] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [club, setClub] = useState(null);
  const [error, setError] = useState("");

  const permisos = useMemo(() => userData?.permisos || [], [userData]);
  const puede = p => permisos.includes(p);

  useEffect(() => {
    (async () => {
      const ids = userData?.torneoIds || [];
      const snaps = await Promise.all(ids.map(id => getDoc(doc(db, "torneos_carnet", id))));
      const lista = ordenarPorNombre(snaps.filter(t => t.exists()).map(t => ({ id:t.id, ...t.data() })).filter(t => t.estado !== "archivado"));
      const porTorneo = await Promise.all(lista.map(t => getDocs(query(collection(db, "clubes_carnet"), where("torneoId", "==", t.id)))));
      setClubes(ordenarPorNombre(porTorneo.flatMap(s => s.docs.map(d => ({ id:d.id, ...d.data() })))));
      setTorneos(lista);
      setTorneoId((lista.find(t => t.estado === "activo") || lista[0])?.id || "");
    })().catch(e => { setError("No se pudieron cargar los equipos: " + e.message); setTorneos([]); });
  }, [userData]);

  async function handleLogout() {
    await signOut(auth);
    navigate("/login");
  }

  if (club) return <ClubDashboard key={club.uid} liga={{ clubId: club.uid, puede, onCambiar: () => { setClub(null); setBusqueda(""); window.scrollTo(0, 0); } }} />;

  const torneo = torneos?.find(t => t.id === torneoId);
  const cerrado = torneo && torneo.estado !== "activo";
  const visibles = clubes.filter(c => c.torneoId === torneoId && simple(c.nombre).includes(simple(busqueda.trim())));
  const acciones = PERMISOS_LIGA.filter(p => puede(p.id)).map(p => p.corto).join(" · ");

  return (
    <div style={{ minHeight:"100vh", background:"#f5f0e8", fontFamily:"sans-serif", paddingBottom:30 }}>
      <div style={{ background:"#1e3a4a", padding:"1rem 1.25rem", display:"flex", alignItems:"center", justifyContent:"space-between", gap:10 }}>
        <div style={{ display:"flex", alignItems:"center", gap:10, minWidth:0 }}>
          <div style={{ width:36, height:36, background:"#e8d5a0", borderRadius:9, display:"flex", alignItems:"center", justifyContent:"center", fontSize:18, flexShrink:0 }}>⚽</div>
          <div style={{ minWidth:0 }}>
            <div style={{ color:"white", fontWeight:600, fontSize:15 }}>Modo Liga</div>
            <div style={{ color:"#e8d5a0", fontSize:11, overflowWrap:"anywhere" }}>{userData?.usuario}</div>
          </div>
        </div>
        <button onClick={handleLogout} style={{ background:"none", border:"none", color:"rgba(255,255,255,0.6)", cursor:"pointer", fontSize:13 }}>Salir</button>
      </div>

      <div style={{ padding:"1.25rem", maxWidth:640, margin:"0 auto" }}>
        <div style={{ fontSize:20, fontWeight:600, color:"#1e3a4a" }}>¿Para qué equipo?</div>
        <div style={{ fontSize:13, color:"#8a9eaa", margin:"3px 0 1rem" }}>{acciones ? `Podés: ${acciones}` : "Tu usuario solo puede ver los jugadores."}</div>

        {error && <div style={{ background:"#fdecea", color:"#c0392b", borderRadius:10, padding:"10px 14px", fontSize:13, marginBottom:12 }}>{error}</div>}
        {torneos === null && <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>Cargando...</div>}
        {torneos?.length === 0 && !error && (
          <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem", background:"white", borderRadius:12, border:"1px solid #ede5d5" }}>Tu usuario no tiene ningún torneo vigente. Consultá con el administrador.</div>
        )}

        {torneos?.length > 0 && (
          <>
            {torneos.length > 1 ? (
              <select aria-label="Torneo" value={torneoId} onChange={e => setTorneoId(e.target.value)}
                style={{ width:"100%", padding:"12px 14px", border:"1.5px solid #ede5d5", borderRadius:10, fontSize:14, background:"white", color:"#1e3a4a", marginBottom:8, boxSizing:"border-box" }}>
                {torneos.map(t => <option key={t.id} value={t.id}>{t.nombre}{t.estado !== "activo" ? " (cerrado)" : ""}</option>)}
              </select>
            ) : (
              <div style={{ fontSize:14, fontWeight:600, color:"#4a6070", marginBottom:8 }}>{torneo?.nombre}</div>
            )}
            {cerrado && (
              <div style={{ background: puede("cerrada") ? "#fff8e1" : "#fdecea", color: puede("cerrada") ? "#7a5c00" : "#c0392b", borderRadius:10, padding:"10px 14px", fontSize:13, marginBottom:8 }}>
                <Icono nombre="candado" texto />{puede("cerrada") ? "La inscripción está cerrada para los clubes, pero vos podés seguir trabajando." : "La inscripción está cerrada: solo vas a ver los jugadores habilitados."}
              </div>
            )}
            <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar equipo..."
              style={{ width:"100%", padding:"12px 14px", border:"1.5px solid #ede5d5", borderRadius:10, fontSize:16, outline:"none", boxSizing:"border-box", marginBottom:12 }} />
            {visibles.length === 0 && (
              <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem", background:"white", borderRadius:12, border:"1px solid #ede5d5" }}>{busqueda.trim() ? "No hay equipos con ese nombre." : "Este torneo todavía no tiene equipos."}</div>
            )}
            <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
              {visibles.map(c => (
                <button key={c.id} onClick={() => { setClub(c); window.scrollTo(0, 0); }}
                  style={{ display:"flex", alignItems:"center", gap:12, width:"100%", background:"white", border:"1px solid #ede5d5", borderRadius:12, padding:"10px 14px", cursor:"pointer", textAlign:"left" }}>
                  {c.logoUrl
                    ? <img src={urlVisualizacion(c.logoUrl, 200)} alt="" loading="lazy" style={{ width:40, height:40, borderRadius:"50%", objectFit:"cover", flexShrink:0 }} />
                    : <span style={{ width:40, height:40, borderRadius:"50%", background:"#f5f0e8", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}><Icono nombre="escudo" /></span>}
                  <span style={{ flex:1, minWidth:0, fontSize:15, fontWeight:600, color:"#1e3a4a", overflowWrap:"anywhere" }}>{c.nombre}</span>
                  <span style={{ color:"#c9a84c", fontSize:20 }}>›</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
