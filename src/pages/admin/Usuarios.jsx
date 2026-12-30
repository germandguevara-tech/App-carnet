import { useState, useEffect } from "react";
import { db } from "../../firebase";
import { collection, getDocs, query, where } from "firebase/firestore";
import Visualizadores, { s } from "./Visualizadores";
import UsuariosLiga from "./UsuariosLiga";
import Icono from "../../components/Icono";

const TIPOS = [
  { rol: "visualizador", label: "Veedores", icono: "ojo", Lista: Visualizadores },
  { rol: "liga", label: "Liga", icono: "persona", Lista: UsuariosLiga },
];

// Usuarios que no son de un club: veedores (solo miran) y liga (fichan por los clubes)
export default function Usuarios() {
  const [rol, setRol] = useState("visualizador");
  const [cantidad, setCantidad] = useState({}); // por rol; la lista abierta la mantiene al día

  useEffect(() => {
    getDocs(query(collection(db, "Usuarios"), where("rol", "in", TIPOS.map(t => t.rol)))).then(snap => {
      const roles = snap.docs.map(d => d.data().rol);
      setCantidad(Object.fromEntries(TIPOS.map(t => [t.rol, roles.filter(r => r === t.rol).length])));
    }).catch(() => {}); // sin la cantidad, los botones andan igual
  }, []);

  const { Lista } = TIPOS.find(t => t.rol === rol);

  return (
    <div>
      <div style={s.titulo}><Icono nombre="persona" tam={25} style={{ verticalAlign:"-4px", marginRight:8 }} />Usuarios</div>
      <div style={{ fontSize:13, color:"#8a9eaa", margin:"6px 0 1rem" }}>Los usuarios de los clubes están en Clubes.</div>
      <div style={{ display:"flex", gap:8, marginBottom:"1.25rem" }}>
        {TIPOS.map(t => {
          const activo = t.rol === rol;
          return (
            <button key={t.rol} onClick={() => setRol(t.rol)} aria-pressed={activo}
              style={{ background: activo ? "#c9a84c" : "white", color:"#1e3a4a", border:`1px solid ${activo ? "#c9a84c" : "#ede5d5"}`, borderRadius:20, padding:"9px 18px", fontSize:14, fontWeight: activo ? 700 : 500, cursor:"pointer", whiteSpace:"nowrap" }}>
              <Icono nombre={t.icono} texto />{t.label}{cantidad[t.rol] !== undefined && ` (${cantidad[t.rol]})`}
            </button>
          );
        })}
      </div>
      <Lista key={rol} onCantidad={n => setCantidad(prev => ({ ...prev, [rol]: n }))} />
    </div>
  );
}
