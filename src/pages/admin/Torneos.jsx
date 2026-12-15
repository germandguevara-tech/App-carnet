import { useState, useEffect } from "react";
import { db } from "../../firebase";
import { collection, addDoc, getDocs, doc, updateDoc, deleteDoc, orderBy, query, where } from "firebase/firestore";

const s = {
  titulo: { fontSize:22, fontWeight:600, color:"#1e3a4a", margin:0 },
  btn: { background:"#1e3a4a", color:"white", border:"none", borderRadius:8, padding:"9px 18px", fontSize:13, fontWeight:600, cursor:"pointer" },
  btnSm: (color) => ({ background:color, color:"white", border:"none", borderRadius:6, padding:"4px 10px", fontSize:11, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }),
  input: { width:"100%", padding:"9px 12px", border:"1.5px solid #ede5d5", borderRadius:8, fontSize:13, outline:"none", boxSizing:"border-box" },
  inputSm: { padding:"5px 6px", border:"1.5px solid #ede5d5", borderRadius:6, fontSize:12, outline:"none", boxSizing:"border-box" },
  label: { fontSize:11, color:"#4a6070", fontWeight:600, textTransform:"uppercase", letterSpacing:"0.8px", display:"block", marginBottom:4 },
  card: { background:"white", borderRadius:12, padding:"1.25rem 1.5rem", border:"1px solid #ede5d5", marginBottom:"1rem" },
  th: { padding:"10px 14px", fontSize:11, fontWeight:600, color:"#8a9eaa", textTransform:"uppercase", letterSpacing:"0.6px", textAlign:"left", borderBottom:"1px solid #ede5d5", whiteSpace:"nowrap" },
  td: { padding:"12px 14px", fontSize:13, color:"#1e3a4a", borderBottom:"1px solid #f5f0e8", verticalAlign:"middle" },
  thCat: { padding:"8px 6px", fontSize:10, fontWeight:600, color:"#8a9eaa", textTransform:"uppercase", letterSpacing:"0.5px", textAlign:"left", borderBottom:"1px solid #ede5d5", whiteSpace:"nowrap" },
  tdCat: { padding:"6px", fontSize:13, color:"#1e3a4a", borderBottom:"1px solid #f5f0e8", verticalAlign:"middle" },
  opcion: { display:"flex", alignItems:"flex-start", gap:10, background:"#f5f0e8", borderRadius:8, padding:"10px 12px", cursor:"pointer" },
  check: { marginTop:2, width:16, height:16, cursor:"pointer", flexShrink:0 },
};

const ESTADO_COLORES = { activo:"#1a6e4a", cerrado:"#c0392b", archivado:"#8a9eaa" };
const ESTADO_BG = { activo:"#e8f5ee", cerrado:"#fdecea", archivado:"#f5f0e8" };

// Ventana emergente: centrada en escritorio, desde abajo en celular
function Modal({ titulo, onClose, isMobile, children }) {
  useEffect(() => {
    const handler = e => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div
      style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", zIndex:1000, display:"flex", alignItems: isMobile ? "flex-end" : "center", justifyContent:"center", padding: isMobile ? 0 : "1rem" }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ background:"white", borderRadius: isMobile ? "16px 16px 0 0" : 16, padding:"1.5rem", width:"100%", maxWidth: isMobile ? "none" : 600, maxHeight:"90vh", overflowY:"auto", boxSizing:"border-box", boxShadow:"0 20px 50px rgba(0,0,0,0.25)" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.25rem" }}>
          <span style={{ fontWeight:700, fontSize:17, color:"#1e3a4a" }}>{titulo}</span>
          <button onClick={onClose} style={{ background:"none", border:"none", fontSize:24, cursor:"pointer", color:"#8a9eaa", lineHeight:1, padding:0 }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Opcion({ checked, onChange, titulo, detalle }) {
  return (
    <label style={s.opcion}>
      <input type="checkbox" style={s.check} checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>
        <span style={{ display:"block", fontSize:13, fontWeight:600, color:"#1e3a4a" }}>{titulo}</span>
        <span style={{ display:"block", fontSize:12, color:"#8a9eaa", marginTop:2 }}>{detalle}</span>
      </span>
    </label>
  );
}

// Formulario completo del torneo (compartido entre crear y editar)
// valores: { nombre, temporada, fechaInicioInscripcion, fechaCierreInscripcion, permitirVariosClubes, noPermitirPases, categorias:[{id, anioNacDesde, anioNacHasta, permitePases}] }
function FormTorneo({ valores, onChange, isMobile, categoriasDisponibles, onQuitarCategoria }) {
  const [catSelect, setCatSelect] = useState("");
  const set = campo => e => onChange(prev => ({ ...prev, [campo]: e.target.value }));
  const setBool = campo => v => onChange(prev => ({ ...prev, [campo]: v }));
  const cats = valores.categorias || [];
  const libres = categoriasDisponibles.filter(c => !cats.some(x => x.id === c.id));
  const getCat = id => categoriasDisponibles.find(c => c.id === id);

  function agregar() {
    if (!catSelect) return;
    const nombre = getCat(catSelect)?.nombre || "";
    const anio = /^\d{4}$/.test(nombre) ? nombre : "";
    onChange(prev => ({ ...prev, categorias: [...(prev.categorias||[]), { id:catSelect, anioNacDesde:anio, anioNacHasta:anio, permitePases:false }] }));
    setCatSelect("");
  }

  function cambiarCat(idx, campo, valor) {
    onChange(prev => ({ ...prev, categorias: prev.categorias.map((c,i) => i===idx ? { ...c, [campo]:valor } : c) }));
  }

  return (
    <div>
      <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr 1fr", gap:14, marginBottom:16 }}>
        <div style={{ gridColumn:"1 / -1" }}>
          <label style={s.label}>Nombre del torneo</label>
          <input style={s.input} value={valores.nombre||""} onChange={set("nombre")} placeholder="Ej: Torneo Apertura 2026" />
        </div>
        <div>
          <label style={s.label}>Temporada</label>
          <input style={s.input} value={valores.temporada||""} onChange={set("temporada")} placeholder="2026" />
        </div>
        <div>
          <label style={s.label}>Inicio inscripción</label>
          <input type="date" style={s.input} value={valores.fechaInicioInscripcion||""} onChange={set("fechaInicioInscripcion")} />
        </div>
        <div>
          <label style={s.label}>Cierre inscripción</label>
          <input type="date" style={s.input} value={valores.fechaCierreInscripcion||""} onChange={set("fechaCierreInscripcion")} />
        </div>
      </div>

      <div style={{ display:"flex", flexDirection:"column", gap:8, marginBottom:16 }}>
        <Opcion
          checked={valores.permitirVariosClubes === true}
          onChange={setBool("permitirVariosClubes")}
          titulo="Permitir inscribir al mismo jugador en distintos clubes"
          detalle="Si no está tildado, un jugador solo puede estar inscripto en un club de este torneo." />
        <Opcion
          checked={valores.noPermitirPases === true}
          onChange={setBool("noPermitirPases")}
          titulo="No permitir pases entre clubes"
          detalle="Un jugador dado de baja en un club no puede ficharse en otro. Las categorías tildadas en “Pases” son la excepción." />
      </div>

      <label style={{ ...s.label, marginBottom:2 }}>Categorías del torneo</label>
      <div style={{ fontSize:12, color:"#8a9eaa", marginBottom:8 }}>Máx.: cantidad máxima de jugadores por club en cada categoría (vacío = sin límite).</div>
      <div style={{ display:"flex", gap:8, marginBottom:10 }}>
        <select style={{ ...s.input, flex:1 }} value={catSelect} onChange={e => setCatSelect(e.target.value)}>
          <option value="">— Agregar categoría —</option>
          {libres.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <button style={{ ...s.btn, padding:"9px 14px" }} onClick={agregar} disabled={!catSelect}>+</button>
      </div>

      {cats.length === 0 ? (
        <div style={{ fontSize:12, color:"#8a9eaa", marginBottom:20 }}>Ninguna categoría agregada</div>
      ) : (
        <div style={{ border:"1px solid #ede5d5", borderRadius:8, overflow:"hidden", marginBottom:20 }}>
          <table style={{ width:"100%", borderCollapse:"collapse" }}>
            <thead style={{ background:"#f5f0e8" }}>
              <tr>
                <th style={{ ...s.thCat, paddingLeft:12 }}>Categoría</th>
                <th style={s.thCat}>Desde</th>
                <th style={s.thCat}>Hasta</th>
                <th style={s.thCat} title="Cantidad máxima de jugadores por club en esta categoría. Vacío = sin límite.">Máx.</th>
                <th style={{ ...s.thCat, textAlign:"center" }}>Pases</th>
                <th style={s.thCat}></th>
              </tr>
            </thead>
            <tbody>
              {cats.map((cat, idx) => {
                const info = getCat(cat.id);
                const esJugador = (info?.tipo || "jugador") === "jugador";
                return (
                  <tr key={cat.id}>
                    <td style={{ ...s.tdCat, paddingLeft:12, fontWeight:600 }}>{info?.nombre || cat.id}</td>
                    <td style={s.tdCat}>
                      <input type="number" style={{ ...s.inputSm, width: isMobile ? 62 : 80 }} value={cat.anioNacDesde||""} onChange={e => cambiarCat(idx, "anioNacDesde", e.target.value)} placeholder="—" />
                    </td>
                    <td style={s.tdCat}>
                      <input type="number" style={{ ...s.inputSm, width: isMobile ? 62 : 80 }} value={cat.anioNacHasta||""} onChange={e => cambiarCat(idx, "anioNacHasta", e.target.value)} placeholder="—" />
                    </td>
                    <td style={s.tdCat}>
                      <input type="number" min="1" style={{ ...s.inputSm, width: isMobile ? 50 : 64 }} value={cat.maxJugadores||""} onChange={e => cambiarCat(idx, "maxJugadores", e.target.value)} placeholder="∞" title="Vacío = sin límite" />
                    </td>
                    <td style={{ ...s.tdCat, textAlign:"center" }}>
                      {esJugador ? (
                        <input type="checkbox" style={{ width:16, height:16, cursor: valores.noPermitirPases ? "pointer" : "not-allowed" }}
                          disabled={!valores.noPermitirPases}
                          title={valores.noPermitirPases ? "Esta categoría permite pases" : "El torneo ya permite pases en todas las categorías"}
                          checked={!valores.noPermitirPases || cat.permitePases === true}
                          onChange={e => cambiarCat(idx, "permitePases", e.target.checked)} />
                      ) : <span style={{ color:"#c5cfd5" }}>—</span>}
                    </td>
                    <td style={{ ...s.tdCat, textAlign:"right", paddingRight:10 }}>
                      <button onClick={() => onQuitarCategoria(cat.id)} title="Quitar categoría" style={{ background:"none", border:"none", cursor:"pointer", color:"#c0392b", fontWeight:700, fontSize:16, lineHeight:1 }}>×</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const FORM_VACIO = { nombre:"", fechaInicioInscripcion:"", fechaCierreInscripcion:"", temporada:"", permitirVariosClubes:false, noPermitirPases:false, categorias:[] };

export default function Torneos() {
  const [torneos, setTorneos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [form, setForm] = useState(FORM_VACIO);
  const [loading, setLoading] = useState(false);
  const [editando, setEditando] = useState(null);
  const [formEdit, setFormEdit] = useState({});
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);

  useEffect(() => { cargarDatos(); }, []);

  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

  async function cargarDatos() {
    const q = query(collection(db, "torneos_carnet"), orderBy("creadoEn", "desc"));
    const snap = await getDocs(q);
    setTorneos(snap.docs.map(d => ({ id:d.id, ...d.data() })));
    const snapCat = await getDocs(query(collection(db, "categorias_carnet"), orderBy("nombre")));
    setCategorias(snapCat.docs.map(d => ({ id:d.id, ...d.data() })));
  }

  function quitarCategoriaCrear(id) {
    setForm(prev => ({ ...prev, categorias: prev.categorias.filter(c => c.id !== id) }));
  }

  async function quitarCategoriaEdit(id) {
    const snap = await getDocs(query(collection(db, "jugadores_carnet"), where("torneoId", "==", editando), where("categoriaId", "==", id)));
    const activos = snap.docs.filter(d => d.data().estado !== "inactivo");
    if (activos.length > 0) {
      alert(`No podés quitar esta categoría porque hay ${activos.length} jugador${activos.length === 1 ? "" : "es"} inscripto${activos.length === 1 ? "" : "s"} en ella para este torneo.`);
      return;
    }
    setFormEdit(prev => ({ ...prev, categorias: (prev.categorias||[]).filter(c => c.id !== id) }));
  }

  async function crearTorneo() {
    if (!form.nombre || !form.fechaInicioInscripcion || !form.fechaCierreInscripcion) return;
    setLoading(true);
    await addDoc(collection(db, "torneos_carnet"), { ...form, estado:"activo", creadoEn: new Date() });
    setForm(FORM_VACIO);
    setMostrarForm(false);
    await cargarDatos();
    setLoading(false);
  }

  async function cambiarEstado(id, estado) {
    await updateDoc(doc(db, "torneos_carnet", id), { estado });
    await cargarDatos();
  }

  function iniciarEdicion(t) {
    const cats = (t.categorias || []).map(c =>
      typeof c === "string" ? { id:c, anioNacDesde:"", anioNacHasta:"", permitePases:false } : { permitePases:false, ...c }
    );
    setFormEdit({
      nombre:t.nombre, temporada:t.temporada||"",
      fechaInicioInscripcion:t.fechaInicioInscripcion, fechaCierreInscripcion:t.fechaCierreInscripcion,
      permitirVariosClubes:t.permitirVariosClubes === true, noPermitirPases:t.noPermitirPases === true,
      categorias:cats,
    });
    setEditando(t.id);
  }

  async function guardarEdicion(id) {
    await updateDoc(doc(db, "torneos_carnet", id), {
      nombre: formEdit.nombre,
      temporada: formEdit.temporada,
      fechaInicioInscripcion: formEdit.fechaInicioInscripcion,
      fechaCierreInscripcion: formEdit.fechaCierreInscripcion,
      permitirVariosClubes: formEdit.permitirVariosClubes === true,
      noPermitirPases: formEdit.noPermitirPases === true,
      categorias: formEdit.categorias || []
    });
    setEditando(null);
    await cargarDatos();
  }

  async function eliminarTorneo(id) {
    const snap = await getDocs(query(collection(db, "clubes_carnet"), where("torneoId", "==", id)));
    if (snap.size > 0) {
      alert("No podés eliminar este torneo porque tiene clubes asociados.");
      return;
    }
    if (!confirm("¿Eliminar este torneo?")) return;
    await deleteDoc(doc(db, "torneos_carnet", id));
    await cargarDatos();
  }

  const btnModal = { ...s.btn, flex:1, padding:"12px 18px", fontSize:14 };

  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.5rem" }}>
        <div style={s.titulo}>🏆 Torneos</div>
        <button style={s.btn} onClick={() => setMostrarForm(true)}>+ Nuevo torneo</button>
      </div>

      {/* Desktop: tabla */}
      {!isMobile && (
        <div style={{ background:"white", borderRadius:12, border:"1px solid #ede5d5", overflow:"hidden" }}>
          <table style={{ width:"100%", borderCollapse:"collapse" }}>
            <thead style={{ background:"#f5f0e8" }}>
              <tr>
                <th style={s.th}>Torneo</th>
                <th style={s.th}>Temporada</th>
                <th style={s.th}>Inscripción</th>
                <th style={{ ...s.th, textAlign:"center" }}>Estado</th>
                <th style={{ ...s.th, textAlign:"center" }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {torneos.length === 0 && (
                <tr><td colSpan={5} style={{ ...s.td, textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>No hay torneos creados todavía.</td></tr>
              )}
              {torneos.map(t => (
                <tr key={t.id}>
                  <td style={{ ...s.td, fontWeight:600 }}>{t.nombre}</td>
                  <td style={s.td}>{t.temporada || "—"}</td>
                  <td style={{ ...s.td, fontSize:12 }}>{t.fechaInicioInscripcion} → {t.fechaCierreInscripcion}</td>
                  <td style={{ ...s.td, textAlign:"center" }}>
                    <span style={{ background: ESTADO_BG[t.estado], color: ESTADO_COLORES[t.estado], borderRadius:6, padding:"3px 10px", fontSize:12, fontWeight:600 }}>
                      {t.estado}
                    </span>
                  </td>
                  <td style={{ ...s.td, textAlign:"center" }}>
                    <div style={{ display:"flex", gap:6, justifyContent:"center" }}>
                      <button style={{ background:"none", border:"1.5px solid #c9a84c", borderRadius:6, padding:"4px 8px", cursor:"pointer", fontSize:14, color:"#c9a84c" }} onClick={() => iniciarEdicion(t)}>✏️</button>
                      {t.estado === "activo" && <button style={s.btnSm("#c0392b")} onClick={() => cambiarEstado(t.id, "cerrado")}>Cerrar</button>}
                      {t.estado === "cerrado" && <button style={s.btnSm("#1a6e4a")} onClick={() => cambiarEstado(t.id, "activo")}>Reabrir</button>}
                      {t.estado !== "archivado" && <button style={s.btnSm("#8a9eaa")} onClick={() => cambiarEstado(t.id, "archivado")}>Archivar</button>}
                      <button style={{ background:"none", border:"1.5px solid #c0392b", borderRadius:6, padding:"4px 8px", cursor:"pointer", fontSize:14, color:"#c0392b" }} onClick={() => eliminarTorneo(t.id)}>✕</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Mobile: cards */}
      {isMobile && (
        <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
          {torneos.length === 0 && (
            <div style={{ ...s.card, textAlign:"center", color:"#8a9eaa" }}>No hay torneos creados todavía.</div>
          )}
          {torneos.map(t => (
            <div key={t.id} style={s.card}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:6 }}>
                <div style={{ fontWeight:700, fontSize:15, color:"#1e3a4a", flex:1, marginRight:8 }}>{t.nombre}</div>
                <span style={{ background: ESTADO_BG[t.estado], color: ESTADO_COLORES[t.estado], borderRadius:6, padding:"3px 10px", fontSize:12, fontWeight:600, whiteSpace:"nowrap" }}>
                  {t.estado}
                </span>
              </div>
              {t.temporada && (
                <div style={{ fontSize:13, color:"#4a6070", marginBottom:4 }}>Temporada: <strong>{t.temporada}</strong></div>
              )}
              <div style={{ fontSize:12, color:"#8a9eaa", marginBottom:14 }}>
                {t.fechaInicioInscripcion} → {t.fechaCierreInscripcion}
              </div>
              <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
                <button style={{ ...s.btn, fontSize:13, padding:"8px 16px" }} onClick={() => iniciarEdicion(t)}>✏️ Editar</button>
                {t.estado === "activo" && <button style={{ ...s.btnSm("#c0392b"), padding:"8px 14px", fontSize:12 }} onClick={() => cambiarEstado(t.id, "cerrado")}>Cerrar</button>}
                {t.estado === "cerrado" && <button style={{ ...s.btnSm("#1a6e4a"), padding:"8px 14px", fontSize:12 }} onClick={() => cambiarEstado(t.id, "activo")}>Reabrir</button>}
                {t.estado !== "archivado" && <button style={{ ...s.btnSm("#8a9eaa"), padding:"8px 14px", fontSize:12 }} onClick={() => cambiarEstado(t.id, "archivado")}>Archivar</button>}
                <button style={{ background:"none", border:"1.5px solid #c0392b", borderRadius:6, padding:"8px 12px", cursor:"pointer", fontSize:14, color:"#c0392b" }} onClick={() => eliminarTorneo(t.id)}>✕</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Ventana: crear torneo */}
      {mostrarForm && (
        <Modal titulo="Nuevo torneo" onClose={() => setMostrarForm(false)} isMobile={isMobile}>
          <FormTorneo valores={form} onChange={setForm} isMobile={isMobile} categoriasDisponibles={categorias} onQuitarCategoria={quitarCategoriaCrear} />
          <div style={{ display:"flex", gap:10 }}>
            <button style={btnModal} onClick={crearTorneo} disabled={loading}>{loading ? "Guardando..." : "Guardar torneo"}</button>
            <button style={{ ...btnModal, background:"#8a9eaa" }} onClick={() => setMostrarForm(false)}>Cancelar</button>
          </div>
        </Modal>
      )}

      {/* Ventana: editar torneo */}
      {editando && (
        <Modal titulo="Editar torneo" onClose={() => setEditando(null)} isMobile={isMobile}>
          <FormTorneo valores={formEdit} onChange={setFormEdit} isMobile={isMobile} categoriasDisponibles={categorias} onQuitarCategoria={quitarCategoriaEdit} />
          <div style={{ display:"flex", gap:10 }}>
            <button style={btnModal} onClick={() => guardarEdicion(editando)}>Guardar cambios</button>
            <button style={{ ...btnModal, background:"#8a9eaa" }} onClick={() => setEditando(null)}>Cancelar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
