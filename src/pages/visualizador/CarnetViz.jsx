import { useState, useEffect } from "react";
import { db } from "../../firebase";
import { collection, getDocs, query, where } from "firebase/firestore";
import CarnetCard from "../../components/CarnetCard";
import { ordenarNombresCategorias } from "../../utils/categorias";

// Carnets de los habilitados del equipo elegido
export default function CarnetViz({ club, torneoNombre, torneoVenceAnio, onVolver }) {
  const [jugadores, setJugadores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filtroCategoria, setFiltroCategoria] = useState("");

  useEffect(() => { cargarDatos(); }, []);

  async function cargarDatos() {
    const snap = await getDocs(query(
      collection(db, "jugadores_carnet"),
      where("clubId", "==", club.uid),
      where("torneoId", "==", club.torneoId),
      where("estado", "==", "habilitado")
    ));
    setJugadores(snap.docs.map(d => ({ id:d.id, ...d.data() })).sort((a, b) => `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`)));
    setLoading(false);
  }

  const categorias = ordenarNombresCategorias([...new Set(jugadores.map(j => j.categoria).filter(Boolean))]);

  const jugadoresFiltrados = jugadores.filter(j =>
    filtroCategoria ? j.categoria === filtroCategoria : true
  );

  return (
    <div style={{ minHeight:"100vh", background:"#1e3a4a", fontFamily:"sans-serif" }}>
      <div style={{ padding:"1rem 1.25rem", display:"flex", alignItems:"center", gap:10 }}>
        <button onClick={onVolver} style={{ background:"none", border:"none", color:"rgba(255,255,255,0.7)", fontSize:20, cursor:"pointer" }}>←</button>
        <div>
          <div style={{ color:"white", fontWeight:600, fontSize:16 }}>Carnets digitales</div>
          <div style={{ color:"#e8d5a0", fontSize:12 }}>{club.nombre}</div>
        </div>
      </div>

      {!loading && categorias.length > 0 && (
        <div style={{ padding:"0.5rem 1.25rem 1rem", overflowX:"auto", display:"flex", gap:8, scrollbarWidth:"none" }}>
          {categorias.map(cat => (
            <button key={cat} onClick={() => setFiltroCategoria(filtroCategoria === cat ? "" : cat)} style={{
              background: filtroCategoria === cat ? "#c9a84c" : "rgba(255,255,255,0.1)",
              color: filtroCategoria === cat ? "#1e3a4a" : "rgba(255,255,255,0.7)",
              border:"none", borderRadius:20, padding:"7px 18px", fontSize:13,
              fontWeight: filtroCategoria === cat ? 700 : 400,
              cursor:"pointer", whiteSpace:"nowrap", transition:"all 0.2s",
            }}>
              {cat}
            </button>
          ))}
        </div>
      )}

      {loading && <div style={{ textAlign:"center", color:"rgba(255,255,255,0.5)", padding:"3rem" }}>Cargando...</div>}

      {!loading && jugadoresFiltrados.length === 0 && (
        <div style={{ textAlign:"center", color:"rgba(255,255,255,0.4)", padding:"3rem", fontSize:14 }}>
          No hay jugadores habilitados en este equipo.
        </div>
      )}

      <div style={{
        display:"flex", gap:12, padding:"0.25rem 1rem 1rem",
        overflowX:"auto", scrollSnapType:"x mandatory",
        scrollbarWidth:"none", WebkitOverflowScrolling:"touch",
      }}>
        {jugadoresFiltrados.map(j => (
          <div key={j.id} style={{ scrollSnapAlign:"center", flexShrink:0, width:"calc(100vw - 2rem)", maxWidth:400 }}>
            <CarnetCard jugador={j} clubData={club} torneoNombre={torneoNombre} torneoVenceAnio={torneoVenceAnio} alturaReservada={460} />
          </div>
        ))}
      </div>

      {jugadoresFiltrados.length > 0 && (
        <div style={{ textAlign:"center", color:"rgba(255,255,255,0.3)", fontSize:12, paddingBottom:"1rem" }}>
          {jugadoresFiltrados.length} jugador{jugadoresFiltrados.length !== 1 ? "es" : ""} · deslizá para ver más
        </div>
      )}
    </div>
  );
}
