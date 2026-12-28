import { useState, useEffect } from "react";
import { db } from "../firebase";
import { doc, getDoc, getDocs, collection, query, where } from "firebase/firestore";
import { useParams } from "react-router-dom";
import { urlVisualizacion } from "../utils/drive";
import { textoVencimientoCarnet } from "../utils/carnet";
import Icono from "../components/Icono";

const MOTIVO_NO_HABILITADO = {
  pendiente: "Inscripción pendiente de revisión",
  rechazado: "Inscripción rechazada",
  baja_solicitada: "Tiene la baja solicitada",
  inactivo: "Jugador inactivo",
  reactivacion_solicitada: "Reactivación pendiente de revisión",
};

// Busca la ficha vigente de un carnet. El QR lleva el número del carnet, que es el de la
// primera ficha del jugador: con "Nueva edición" se crea una ficha nueva que guarda ese
// número en carnetId, y la primera queda en el torneo archivado. De todas las fichas de
// ese carnet se usa la más nueva de un torneo no archivado.
// Devuelve { jugador, torneo }, o null si el carnet no existe.
async function buscarFichaVigente(numero) {
  const [propia, siguientes] = await Promise.all([
    getDoc(doc(db, "jugadores_carnet", numero)),
    getDocs(query(collection(db, "jugadores_carnet"), where("carnetId", "==", numero))),
  ]);
  const fichas = new Map();
  [propia, ...siguientes.docs].filter(d => d.exists()).forEach(d => fichas.set(d.id, { id: d.id, ...d.data() }));
  if (fichas.size === 0) return null;

  const lista = await Promise.all([...fichas.values()].map(async jugador => {
    const snap = jugador.torneoId ? await getDoc(doc(db, "torneos_carnet", jugador.torneoId)) : null;
    return { jugador, torneo: snap?.exists() ? snap.data() : null };
  }));
  const fecha = x => x.jugador.creadoEn?.toMillis?.() || 0;
  lista.sort((a, b) => fecha(b) - fecha(a));
  return lista.find(x => x.torneo?.estado !== "archivado") || lista[0];
}

// Pantalla que se abre al escanear el QR de un carnet.
// - idJugador / embebido: la pestaña Verificar del club la muestra dentro de su propia pantalla.
export default function Verificar({ idJugador, embebido = false }) {
  const params = useParams();
  const id = idJugador || params.id;
  const [jugador, setJugador] = useState(null);
  const [club, setClub] = useState(null);
  const [torneo, setTorneo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => { cargarJugador(); }, [id]);

  async function cargarJugador() {
    setLoading(true); setError("");
    try {
      const ficha = await buscarFichaVigente(id);
      if (!ficha) { setError("Jugador no encontrado"); setLoading(false); return; }
      const snapClub = await getDocs(query(collection(db, "clubes_carnet"), where("uid", "==", ficha.jugador.clubId)));
      setJugador(ficha.jugador);
      setClub(snapClub.empty ? null : snapClub.docs[0].data());
      setTorneo(ficha.torneo);
    } catch (e) {
      setError("Error al cargar el carnet");
    }
    setLoading(false);
  }

  const fondo = embebido
    ? { background:"#1e3a4a", borderRadius:16, padding:"1.25rem 1rem" }
    : { minHeight:"100vh", background:"#1e3a4a", padding:"1.25rem 1rem", boxSizing:"border-box" };

  if (loading) return (
    <div style={{ ...fondo, display:"flex", alignItems:"center", justifyContent:"center", minHeight: embebido ? 200 : "100vh" }}>
      <div style={{ color:"white", fontSize:14 }}>Verificando carnet...</div>
    </div>
  );

  // Carnet inexistente, o de un torneo archivado: no se muestra ningún dato del jugador
  const archivado = torneo?.estado === "archivado";
  if (error || archivado) return (
    <div style={{ ...fondo, display:"flex", alignItems:"center", justifyContent:"center", minHeight: embebido ? 260 : "100vh" }}>
      <div style={{ width:"100%", maxWidth:380, background:"#fdecea", borderRadius:16, padding:"2rem 1.25rem", textAlign:"center", fontFamily:"sans-serif" }}>
        <div style={{ fontSize:48, marginBottom:8 }}><Icono nombre="mal" tam="1em" color="#c0392b" /></div>
        {archivado ? (<>
          <div style={{ color:"#c0392b", fontSize:20, fontWeight:800, letterSpacing:"1px", marginBottom:8 }}>NO INSCRIPTO/A</div>
          <div style={{ color:"#7a2a20", fontSize:14 }}>Este jugador/a no está inscripto/a en un torneo vigente.</div>
        </>) : (<>
          <div style={{ color:"#c0392b", fontSize:20, fontWeight:800, letterSpacing:"1px", marginBottom:8 }}>CARNET NO VÁLIDO</div>
          <div style={{ color:"#7a2a20", fontSize:14 }}>{error}</div>
        </>)}
      </div>
    </div>
  );

  const habilitado = jugador.estado === "habilitado";
  const ahora = new Date();

  return (
    <div style={{ ...fondo, display:"flex", justifyContent:"center", fontFamily:"sans-serif" }}>
      <div style={{ width:"100%", maxWidth:400 }}>

        {/* Estado: lo primero que se ve */}
        <div style={{ background: habilitado ? "#e8f5ee" : "#fdecea", border:`2px solid ${habilitado ? "#1a6e4a" : "#c0392b"}`, borderRadius:14, padding:"12px 16px", textAlign:"center", marginBottom:12 }}>
          <div style={{ fontSize:20, fontWeight:800, color: habilitado ? "#1a6e4a" : "#c0392b", letterSpacing:"1px" }}>
            {habilitado ? <><Icono nombre="ok" texto />HABILITADO</> : <><Icono nombre="mal" texto />NO HABILITADO</>}
          </div>
          {!habilitado && (
            <div style={{ fontSize:13, color:"#7a2a20", marginTop:4 }}>{MOTIVO_NO_HABILITADO[jugador.estado] || "No está habilitado para jugar"}</div>
          )}
        </div>

        <div style={{ background:"white", borderRadius:20, overflow:"hidden", boxShadow:"0 8px 32px rgba(0,0,0,0.3)" }}>
          <div style={{ background:"#1e3a4a", padding:"12px 1.25rem 1rem", display:"flex", flexDirection:"column", alignItems:"center", borderBottom:"1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:10, marginBottom:12, maxWidth:"100%" }}>
              {club?.logoUrl && (
                <img src={urlVisualizacion(club.logoUrl, 200)} alt="" style={{ width:44, height:44, borderRadius:"50%", objectFit:"cover", flexShrink:0 }} />
              )}
              <div style={{ minWidth:0 }}>
                <div style={{ color:"white", fontSize:15, fontWeight:700, letterSpacing:"1px", lineHeight:1.2 }}>{(club?.nombre || "Club").toUpperCase()}</div>
                {torneo?.nombre && <div style={{ color:"#e8d5a0", fontSize:12, marginTop:2 }}>{torneo.nombre}</div>}
              </div>
            </div>

            <div style={{ width:"min(60%, 220px)", aspectRatio:"3 / 4", borderRadius:12, overflow:"hidden", border:"3px solid rgba(255,255,255,0.15)", background:"#2e5266", display:"flex", alignItems:"center", justifyContent:"center" }}>
              {jugador.fotoCarnetUrl
                ? <img src={urlVisualizacion(jugador.fotoCarnetUrl, 400)} alt="foto" style={{ width:"100%", height:"100%", objectFit:"cover" }} />
                : <span style={{ fontSize:48, opacity:0.3 }}><Icono nombre="persona" tam="1em" color="#8a9eaa" /></span>}
            </div>

            <div style={{ marginTop:14, background:"#c9a84c", color:"#1e3a4a", borderRadius:8, padding:"6px 22px", fontSize:15, fontWeight:700, textTransform:"uppercase", letterSpacing:"1.5px" }}>
              {jugador.categoria}
            </div>
          </div>

          <div style={{ padding:"1rem 1.25rem 1.25rem" }}>
            <div style={{ fontSize:18, fontWeight:700, color:"#1e3a4a", marginBottom:10, lineHeight:1.3, wordBreak:"break-word" }}>
              {jugador.apellido?.toUpperCase()}, {jugador.nombre?.toUpperCase()}
            </div>
            <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
              <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                <span style={{ fontSize:12, color:"#8a9eaa", width:90 }}>Documento</span>
                <span style={{ fontSize:15, fontWeight:600, color:"#1e3a4a" }}>{jugador.dni}</span>
              </div>
              <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                <span style={{ fontSize:12, color:"#8a9eaa", width:90 }}>Nacimiento</span>
                <span style={{ fontSize:15, fontWeight:600, color:"#1e3a4a" }}>
                  {jugador.fechaNacimiento ? jugador.fechaNacimiento.split("-").reverse().join("/") : "—"}
                </span>
              </div>
              {textoVencimientoCarnet(jugador, torneo) && (
                <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                  <span style={{ fontSize:12, color:"#8a9eaa", width:90 }}>Vence</span>
                  <span style={{ fontSize:15, fontWeight:600, color:"#1e3a4a" }}>{textoVencimientoCarnet(jugador, torneo)}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div style={{ textAlign:"center", marginTop:"0.75rem", color:"rgba(255,255,255,0.4)", fontSize:11 }}>
          Verificado el {ahora.toLocaleDateString("es-AR")} a las {ahora.toLocaleTimeString("es-AR", { hour:"2-digit", minute:"2-digit" })}
        </div>
      </div>
    </div>
  );
}
