import { useState, useEffect } from "react";
import { db } from "../../firebase";
import { collection, addDoc, getDocs, doc, deleteDoc, updateDoc, query, where, writeBatch } from "firebase/firestore";
import { nombresArchivosGuardados } from "../../utils/drive";

const s = {
  titulo: { fontSize:22, fontWeight:600, color:"#1e3a4a", margin:0 },
  btn: { background:"#1e3a4a", color:"white", border:"none", borderRadius:8, padding:"9px 18px", fontSize:13, fontWeight:600, cursor:"pointer" },
  btnSm: (color) => ({ background:color, color:"white", border:"none", borderRadius:6, padding:"4px 10px", fontSize:11, fontWeight:600, cursor:"pointer" }),
  input: { width:"100%", padding:"9px 12px", border:"1.5px solid #ede5d5", borderRadius:8, fontSize:13, outline:"none", boxSizing:"border-box" },
  label: { fontSize:11, color:"#4a6070", fontWeight:600, textTransform:"uppercase", letterSpacing:"0.8px", display:"block", marginBottom:4 },
  th: { padding:"10px 14px", fontSize:11, fontWeight:600, color:"#8a9eaa", textTransform:"uppercase", letterSpacing:"0.6px", textAlign:"left", borderBottom:"1px solid #ede5d5", whiteSpace:"nowrap" },
  td: { padding:"12px 14px", fontSize:13, color:"#1e3a4a", borderBottom:"1px solid #f5f0e8", verticalAlign:"middle" },
};

// Orden de la lista: primero las de jugadores (años de mayor a menor, después
// PRIMERA, RESERVA, TERCERA... y el resto alfabético) y al final los directivos.
const ORDEN_DIVISIONES = ["PRIMERA", "RESERVA", "TERCERA", "CUARTA", "QUINTA", "SEXTA", "SEPTIMA", "OCTAVA", "NOVENA"];

function claveOrden(c) {
  const nombre = (c.nombre || "").toUpperCase();
  const grupo = c.tipo === "directivo" ? 2 : /^\d{4}$/.test(nombre) ? 0 : 1;
  if (grupo === 0) return [0, -Number(nombre), ""];
  const pos = ORDEN_DIVISIONES.indexOf(nombre);
  return [grupo, pos === -1 ? 99 : pos, nombre];
}

function ordenarCategorias(lista) {
  return [...lista].sort((a, b) => {
    const ka = claveOrden(a), kb = claveOrden(b);
    return ka[0] - kb[0] || ka[1] - kb[1] || ka[2].localeCompare(kb[2]);
  });
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 768);
  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);
  return isMobile;
}

// Ventana para crear o editar una categoría
function ModalCategoria({ categoria, categorias, isMobile, onClose, onGuardado }) {
  const esNueva = !categoria;
  const [nombre, setNombre] = useState(categoria?.nombre || "");
  const [tipo, setTipo] = useState(categoria?.tipo || "jugador");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [progreso, setProgreso] = useState("");

  useEffect(() => {
    const handler = e => { if (e.key === "Escape" && !guardando) onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [guardando]);

  async function guardar() {
    const nombreNuevo = nombre.trim().replace(/\s+/g, " ").toUpperCase();
    if (!nombreNuevo) { setError("Completá el nombre"); return; }
    if (categorias.some(c => c.id !== categoria?.id && (c.nombre || "").trim().toUpperCase() === nombreNuevo)) {
      setError(`Ya existe la categoría "${nombreNuevo}".`);
      return;
    }
    setGuardando(true); setError("");
    try {
      if (esNueva) {
        await addDoc(collection(db, "categorias_carnet"), { nombre: nombreNuevo, tipo });
      } else {
        const nombreViejo = categoria.nombre;
        if (nombreNuevo !== nombreViejo) {
          // Cada jugador guarda el nombre de su categoría: se actualizan todos.
          // Los archivos de Drive conservan su nombre; se guarda cuál es (para el Excel).
          setProgreso("Actualizando jugadores...");
          const snap = await getDocs(query(collection(db, "jugadores_carnet"), where("categoria", "==", nombreViejo)));
          for (let i = 0; i < snap.docs.length; i += 400) {
            const batch = writeBatch(db);
            snap.docs.slice(i, i + 400).forEach(d => {
              const j = d.data();
              const cambios = { categoria: nombreNuevo };
              if (!j.nombresArchivos) cambios.nombresArchivos = nombresArchivosGuardados(j);
              batch.update(d.ref, cambios);
            });
            await batch.commit();
          }
        }
        await updateDoc(doc(db, "categorias_carnet", categoria.id), { nombre: nombreNuevo, tipo });
      }
      onGuardado();
    } catch (err) {
      setError("Error al guardar: " + err.message);
      setGuardando(false);
      setProgreso("");
    }
  }

  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget && !guardando) onClose(); }}
      style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems: isMobile ? "flex-end" : "center", justifyContent:"center", zIndex:1000 }}>
      <div style={{ background:"white", borderRadius: isMobile ? "16px 16px 0 0" : 16, padding: isMobile ? "1.5rem 1.25rem" : "2rem", width:"100%", maxWidth:420, boxSizing:"border-box" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.25rem" }}>
          <div style={{ fontSize:16, fontWeight:600, color:"#1e3a4a" }}>{esNueva ? "📋 Nueva categoría" : "✏️ Editar categoría"}</div>
          <button onClick={onClose} disabled={guardando} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:"#8a9eaa" }}>×</button>
        </div>
        <div style={{ marginBottom:12 }}>
          <label style={s.label}>Nombre</label>
          <input style={{ ...s.input, textTransform:"uppercase" }} value={nombre} autoFocus
            onChange={e => { setNombre(e.target.value); setError(""); }}
            onKeyDown={e => { if (e.key === "Enter") guardar(); }}
            placeholder="Ej: 2015, PRIMERA, TECNICO" />
        </div>
        <div style={{ marginBottom:12 }}>
          <label style={s.label}>Tipo</label>
          <select style={s.input} value={tipo} onChange={e => setTipo(e.target.value)}>
            <option value="jugador">Jugador</option>
            <option value="directivo">Directivo (delegados, técnicos)</option>
          </select>
        </div>
        {!esNueva && nombre.trim().toUpperCase() !== categoria.nombre && nombre.trim() && (
          <div style={{ fontSize:12, color:"#7a5c00", background:"#fff8e1", border:"1px solid #f0c040", borderRadius:8, padding:"8px 12px", marginBottom:12 }}>
            Los jugadores de "{categoria.nombre}" pasan a "{nombre.trim().toUpperCase()}" en todos los torneos.
          </div>
        )}
        {error && <div style={{ color:"#c0392b", fontSize:12, marginBottom:10 }}>{error}</div>}
        <div style={{ display:"flex", gap:8 }}>
          <button style={s.btn} onClick={guardar} disabled={guardando}>{guardando ? (progreso || "Guardando...") : "Guardar"}</button>
          <button style={{ ...s.btn, background:"#8a9eaa" }} onClick={onClose} disabled={guardando}>Cancelar</button>
        </div>
      </div>
    </div>
  );
}

export default function Categorias() {
  const isMobile = useIsMobile();
  const [categorias, setCategorias] = useState([]);
  const [modal, setModal] = useState(null); // null | { categoria: null (nueva) o la categoría a editar }

  useEffect(() => { cargarCategorias(); }, []);

  async function cargarCategorias() {
    const snap = await getDocs(collection(db, "categorias_carnet"));
    setCategorias(ordenarCategorias(snap.docs.map(d => ({ id:d.id, ...d.data() }))));
  }

  async function eliminarCategoria(c) {
    const snapTorneos = await getDocs(collection(db, "torneos_carnet"));
    const torneoConCategoria = snapTorneos.docs.find(d => {
      const cats = d.data().categorias || [];
      return cats.some(x => (typeof x === "string" ? x === c.id : x.id === c.id));
    });
    if (torneoConCategoria) {
      alert(`No podés eliminar esta categoría porque está asignada al torneo "${torneoConCategoria.data().nombre}". Primero quitala del torneo.`);
      return;
    }
    if (!confirm(`¿Eliminar la categoría "${c.nombre}"?`)) return;
    await deleteDoc(doc(db, "categorias_carnet", c.id));
    await cargarCategorias();
  }

  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.5rem" }}>
        <div style={s.titulo}>📋 Categorías</div>
        <button style={s.btn} onClick={() => setModal({ categoria: null })}>+ Nueva categoría</button>
      </div>

      <div style={{ background:"white", borderRadius:12, border:"1px solid #ede5d5", overflow:"hidden" }}>
        <table style={{ width:"100%", borderCollapse:"collapse" }}>
          <thead style={{ background:"#f5f0e8" }}>
            <tr>
              <th style={s.th}>Categoría</th>
              <th style={s.th}>Tipo</th>
              <th style={{ ...s.th, textAlign:"center" }}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {categorias.length === 0 && (
              <tr><td colSpan={3} style={{ ...s.td, textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>No hay categorías creadas todavía.</td></tr>
            )}
            {categorias.map(c => (
              <tr key={c.id}>
                <td style={{ ...s.td, fontWeight:600 }}>{c.nombre}</td>
                <td style={s.td}>
                  <span style={{ background: c.tipo==="directivo" ? "#e8d5a0" : "#e8f5ee", color: c.tipo==="directivo" ? "#7a5c00" : "#1a6e4a", borderRadius:4, padding:"2px 8px", fontSize:11, fontWeight:600 }}>
                    {c.tipo === "directivo" ? "Directivo" : "Jugador"}
                  </span>
                </td>
                <td style={{ ...s.td, textAlign:"center" }}>
                  <div style={{ display:"flex", gap:6, justifyContent:"center" }}>
                    <button style={s.btnSm("#c9a84c")} onClick={() => setModal({ categoria: c })}>Editar</button>
                    <button style={s.btnSm("#c0392b")} onClick={() => eliminarCategoria(c)}>Eliminar</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modal && (
        <ModalCategoria
          categoria={modal.categoria}
          categorias={categorias}
          isMobile={isMobile}
          onClose={() => setModal(null)}
          onGuardado={async () => { setModal(null); await cargarCategorias(); }}
        />
      )}
    </div>
  );
}
