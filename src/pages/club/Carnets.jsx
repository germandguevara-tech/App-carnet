import { useState, useEffect } from "react";
import { db } from "../../firebase";
import { collection, getDocs, getDoc, doc, query, where } from "firebase/firestore";
import CarnetCard from "../../components/CarnetCard";
import { ordenarNombresCategorias } from "../../utils/categorias";
import Icono from "../../components/Icono";

export default function Carnets({ userData, onVolver }) {
  const [jugadores, setJugadores] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [categoriaFiltro, setCategoriaFiltro] = useState("");
  const [loading, setLoading] = useState(true);
  const [carnetsDesactivados, setCarnetsDesactivados] = useState(false);
  const [clubData, setClubData] = useState(null);
  const [torneoNombre, setTorneoNombre] = useState("");
  const [torneoVenceAnio, setTorneoVenceAnio] = useState("");

  useEffect(() => { cargarJugadores(); }, [userData]);

  async function cargarJugadores() {
    if (!userData?.clubId) return;
    setLoading(true);
    const snapClub = await getDocs(query(collection(db, "clubes_carnet"), where("uid", "==", userData.clubId)));
    if (!snapClub.empty) {
      const clubInfo = snapClub.docs[0].data();
      setClubData(clubInfo);
      // Carnets: tienen que estar prendidos en el torneo y en el club
      let carnetsTorneo = true;
      if (clubInfo.torneoId) {
        const torneoSnap = await getDoc(doc(db, "torneos_carnet", clubInfo.torneoId));
        if (torneoSnap.exists()) {
          carnetsTorneo = torneoSnap.data().carnetsActivos !== false;
          setTorneoNombre(torneoSnap.data().nombre || "");
          setTorneoVenceAnio(torneoSnap.data().carnetVenceAnio || "");
        }
      }
      if (clubInfo.carnetsActivos === false || !carnetsTorneo) {
        setJugadores([]);
        setCategorias([]);
        setLoading(false);
        setCarnetsDesactivados(true);
        return;
      }
    }
    setCarnetsDesactivados(false);
    const snap = await getDocs(query(
      collection(db, "jugadores_carnet"),
      where("clubId", "==", userData.clubId),
      where("estado", "==", "habilitado")
    ));
    const torneoActualId = snapClub.empty ? null : snapClub.docs[0].data().torneoId;
    // Solo los carnets del torneo actual del club (no los de ediciones anteriores)
    const lista = snap.docs.map(d => ({ id:d.id, ...d.data() })).filter(j => !torneoActualId || j.torneoId === torneoActualId);
    setJugadores(lista);
    const snapCats = await getDocs(collection(db, "categorias_carnet"));
    lista.sort((a, b) => `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`));
    const cats = ordenarNombresCategorias([...new Set(lista.map(j => j.categoria).filter(Boolean))], snapCats.docs.map(d => d.data()));
    setCategorias(cats);
    if (cats.length > 0) setCategoriaFiltro(cats[0]);
    setLoading(false);
  }

  const jugadoresFiltrados = categoriaFiltro
    ? jugadores.filter(j => j.categoria === categoriaFiltro)
    : jugadores;

  return (
    <div style={{ minHeight:"100vh", background:"#1e3a4a", fontFamily:"sans-serif" }}>

      <div style={{ padding:"1rem 1.25rem", display:"flex", alignItems:"center", gap:10 }}>
        <button onClick={onVolver} style={{ background:"none", border:"none", color:"rgba(255,255,255,0.7)", fontSize:20, cursor:"pointer" }}>←</button>
        <div style={{ color:"white", fontWeight:600, fontSize:16 }}>Carnets digitales</div>
      </div>

      {carnetsDesactivados && (
        <div style={{ margin:"1rem 1.25rem", background:"rgba(255,255,255,0.1)", borderRadius:12, padding:"2rem", textAlign:"center" }}>
          <div style={{ fontSize:36, marginBottom:"0.75rem" }}><Icono nombre="prohibido" tam="1em" /></div>
          <div style={{ color:"white", fontWeight:600, fontSize:15, marginBottom:6 }}>Carnets desactivados</div>
          <div style={{ color:"rgba(255,255,255,0.6)", fontSize:13 }}>Los carnets digitales no están disponibles para este club en este momento.</div>
        </div>
      )}

      <div style={{ padding:"0 1.25rem 1rem", overflowX:"auto", display:"flex", gap:8, scrollbarWidth:"none" }}>
        {categorias.map(cat => (
          <button key={cat} onClick={() => setCategoriaFiltro(cat)} style={{
            background: categoriaFiltro === cat ? "#c9a84c" : "rgba(255,255,255,0.1)",
            color: categoriaFiltro === cat ? "#1e3a4a" : "rgba(255,255,255,0.7)",
            border: "none", borderRadius:20, padding:"7px 18px", fontSize:13,
            fontWeight: categoriaFiltro === cat ? 700 : 400,
            cursor:"pointer", whiteSpace:"nowrap", transition:"all 0.2s"
          }}>
            {cat}
          </button>
        ))}
      </div>

      {loading && (
        <div style={{ textAlign:"center", color:"rgba(255,255,255,0.5)", padding:"3rem" }}>Cargando...</div>
      )}
      {!loading && !carnetsDesactivados && jugadoresFiltrados.length === 0 && (
        <div style={{ textAlign:"center", color:"rgba(255,255,255,0.4)", padding:"3rem", fontSize:14 }}>
          {jugadores.length === 0 ? "Todavía no hay jugadores habilitados." : "No hay jugadores habilitados en esta categoría."}
        </div>
      )}

      <div style={{
        display:"flex", gap:12, padding:"0.25rem 1rem 1rem",
        overflowX:"auto", scrollSnapType:"x mandatory",
        scrollbarWidth:"none", WebkitOverflowScrolling:"touch"
      }}>
        {jugadoresFiltrados.map(j => (
          <div key={j.id} style={{
            scrollSnapAlign:"center", flexShrink:0,
            width: "calc(100vw - 2rem)", maxWidth:400,
          }}>
            <CarnetCard jugador={j} clubData={clubData} torneoNombre={torneoNombre} torneoVenceAnio={torneoVenceAnio} alturaReservada={440} />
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
