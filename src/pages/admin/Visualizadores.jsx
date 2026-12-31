import { useState, useEffect } from "react";
import { db, authSecondary, functions } from "../../firebase";
import { collection, getDocs, doc, setDoc, updateDoc, deleteDoc, query, where } from "firebase/firestore";
import { createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import Icono from "../../components/Icono";
import CampoClave from "../../components/CampoClave";

// Lo que está exportado lo usa también UsuariosLiga.jsx
export function generarEmail(usuario) {
  return usuario.trim().toLowerCase()
    .replace(/\s+/g, "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "") + "@app-carnet.com";
}

const ESTADOS_OPCIONES = [
  { id:"pendiente", label:"Pendiente" },
  { id:"habilitado", label:"Habilitado" },
  { id:"rechazado", label:"Rechazado" },
  { id:"baja_solicitada", label:"Baja solicitada" },
  { id:"inactivo", label:"Inactivo" },
  { id:"reactivacion_solicitada", label:"Reactivación" },
];
const etiquetaEstado = id => ESTADOS_OPCIONES.find(e => e.id === id)?.label || id;

export const s = {
  titulo: { fontSize:22, fontWeight:600, color:"#1e3a4a", margin:0 },
  btn: { background:"#1e3a4a", color:"white", border:"none", borderRadius:8, padding:"9px 18px", fontSize:13, fontWeight:600, cursor:"pointer" },
  btnSm: (color) => ({ background:color, color:"white", border:"none", borderRadius:6, padding:"4px 10px", fontSize:11, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }),
  input: { width:"100%", padding:"9px 12px", border:"1.5px solid #ede5d5", borderRadius:8, fontSize:13, outline:"none", boxSizing:"border-box" },
  label: { fontSize:11, color:"#4a6070", fontWeight:600, textTransform:"uppercase", letterSpacing:"0.8px", display:"block", marginBottom:4 },
  th: { padding:"10px 14px", fontSize:11, fontWeight:600, color:"#8a9eaa", textTransform:"uppercase", letterSpacing:"0.6px", textAlign:"left", borderBottom:"1px solid #ede5d5", whiteSpace:"nowrap" },
  td: { padding:"12px 14px", fontSize:13, color:"#1e3a4a", borderBottom:"1px solid #f5f0e8", verticalAlign:"middle" },
};

export function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 768);
  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);
  return isMobile;
}

// Ventana emergente: se cierra con Escape, con la ✕ o tocando afuera
export function Modal({ titulo, onClose, bloqueado, isMobile, maxWidth = 460, zIndex = 1000, children }) {
  useEffect(() => {
    const handler = e => { if (e.key === "Escape" && !bloqueado) onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [bloqueado]);
  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget && !bloqueado) onClose(); }}
      style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems: isMobile ? "flex-end" : "center", justifyContent:"center", zIndex }}>
      <div style={{ background:"white", borderRadius: isMobile ? "16px 16px 0 0" : 16, padding: isMobile ? "1.5rem 1.25rem" : "2rem", width:"100%", maxWidth, maxHeight:"90vh", overflowY:"auto", boxSizing:"border-box" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.25rem" }}>
          <div style={{ fontSize:16, fontWeight:600, color:"#1e3a4a" }}>{titulo}</div>
          <button onClick={onClose} disabled={bloqueado} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:"#8a9eaa" }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Switch({ value, onChange }) {
  return (
    <div onClick={onChange} style={{ width:44, height:24, borderRadius:12, background: value ? "#1a6e4a" : "#ced4da", cursor:"pointer", position:"relative", transition:"background 0.2s", flexShrink:0 }}>
      <div style={{ position:"absolute", top:3, left: value ? 23 : 3, width:18, height:18, borderRadius:"50%", background:"white", transition:"left 0.2s", boxShadow:"0 1px 3px rgba(0,0,0,0.2)" }} />
    </div>
  );
}

function CheckboxEstados({ valor, onChange }) {
  return (
    <div style={{ display:"flex", gap:12, flexWrap:"wrap" }}>
      {ESTADOS_OPCIONES.map(e => (
        <label key={e.id} style={{ display:"flex", alignItems:"center", gap:5, cursor:"pointer", fontSize:13 }}>
          <input type="checkbox" checked={valor.includes(e.id)} onChange={() => onChange(e.id)} />
          {e.label}
        </label>
      ))}
    </div>
  );
}

// Torneos para elegir: sin los archivados (salvo el que ya tiene asignado), activos primero
function opcionesTorneo(torneos, torneoIdActual) {
  const orden = { activo:0, cerrado:1, archivado:2 };
  return torneos
    .filter(t => t.estado !== "archivado" || t.id === torneoIdActual)
    .sort((a, b) => (orden[a.estado] ?? 1) - (orden[b.estado] ?? 1) || (a.nombre || "").localeCompare(b.nombre || ""))
    .map(t => <option key={t.id} value={t.id}>{t.nombre}{t.estado === "archivado" ? " (archivado)" : t.estado === "cerrado" ? " (cerrado)" : ""}</option>);
}

// Campos compartidos por "nuevo" y "editar": torneo, estados, carnets y fotos del DNI
function CamposPermisos({ valores, setValores, torneos }) {
  function toggleEstado(id) {
    setValores(prev => ({ ...prev, estadosVisibles: prev.estadosVisibles.includes(id) ? prev.estadosVisibles.filter(e => e !== id) : [...prev.estadosVisibles, id] }));
  }
  return (
    <>
      <div style={{ marginBottom:"1rem" }}>
        <label style={s.label}>Torneo asignado</label>
        <select style={s.input} value={valores.torneoId} onChange={e => setValores(prev => ({ ...prev, torneoId:e.target.value }))}>
          <option value="">— Seleccioná —</option>
          {opcionesTorneo(torneos, valores.torneoId)}
        </select>
      </div>
      <div style={{ marginBottom:"1rem" }}>
        <label style={{ ...s.label, marginBottom:8 }}>Estados que puede ver</label>
        <CheckboxEstados valor={valores.estadosVisibles} onChange={toggleEstado} />
      </div>
      <label style={{ display:"flex", alignItems:"center", gap:8, cursor:"pointer", fontSize:13, marginBottom:8 }}>
        <input type="checkbox" checked={valores.verCarnets} onChange={e => setValores(prev => ({ ...prev, verCarnets:e.target.checked }))} />
        Puede ver carnets digitales
      </label>
      <label style={{ display:"flex", alignItems:"center", gap:8, cursor:"pointer", fontSize:13, marginBottom:"1.25rem" }}>
        <input type="checkbox" checked={valores.verDni} onChange={e => setValores(prev => ({ ...prev, verDni:e.target.checked }))} />
        Puede ver las fotos del DNI
      </label>
    </>
  );
}

function validarPermisos(v) {
  if (!v.torneoId) return "Seleccioná un torneo";
  if (v.estadosVisibles.length === 0) return "Tildá al menos un estado (si no, no va a ver ningún jugador)";
  return "";
}

export function ModalCambiarPassword({ usuario, isMobile, onClose }) {
  const [pass1, setPass1] = useState("");
  const [pass2, setPass2] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);

  async function guardar() {
    if (pass1.length < 6) { setError("Mínimo 6 caracteres"); return; }
    if (pass1 !== pass2) { setError("Las contraseñas no coinciden"); return; }
    setLoading(true); setError("");
    try {
      const fn = httpsCallable(functions, "cambiarPasswordUsuario");
      await fn({ uid: usuario.uid || usuario.docId || usuario.id, nuevaPassword: pass1 });
      setOk(true);
    } catch(err) { setError("Error: " + (err.message || "No se pudo cambiar")); }
    setLoading(false);
  }

  return (
    <Modal titulo={<><Icono nombre="llave" texto color="#a8842c" />Cambiar contraseña</>} onClose={onClose} bloqueado={loading} isMobile={isMobile} maxWidth={380} zIndex={1100}>
      <div style={{ fontSize:13, color:"#4a6070", marginBottom:"1rem" }}>{usuario.usuario || usuario.email}</div>
      {ok ? (
        <div style={{ color:"#1a6e4a", fontSize:13, fontWeight:600 }}><Icono nombre="ok" texto />Contraseña actualizada correctamente.</div>
      ) : (
        <>
          <div style={{ marginBottom:12 }}>
            <label style={s.label}>Nueva contraseña</label>
            <CampoClave autoComplete="new-password" style={s.input} value={pass1} onChange={e => setPass1(e.target.value)} placeholder="Mínimo 6 caracteres" />
          </div>
          <div style={{ marginBottom:12 }}>
            <label style={s.label}>Confirmar contraseña</label>
            <CampoClave autoComplete="new-password" style={s.input} value={pass2} onChange={e => setPass2(e.target.value)} placeholder="Repetir contraseña" />
          </div>
          {error && <div style={{ color:"#c0392b", fontSize:12, marginBottom:8 }}>{error}</div>}
          <div style={{ display:"flex", gap:8 }}>
            <button style={s.btn} onClick={guardar} disabled={loading}>{loading ? "Guardando..." : "Guardar"}</button>
            <button style={{ ...s.btn, background:"#8a9eaa" }} onClick={onClose}>Cancelar</button>
          </div>
        </>
      )}
    </Modal>
  );
}

function ModalEditar({ viz, torneos, isMobile, onClose }) {
  const [valores, setValores] = useState({
    torneoId: viz.torneoId || "",
    estadosVisibles: viz.estadosVisibles || [],
    verCarnets: viz.verCarnets === true,
    verDni: viz.verDni !== false,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function guardar() {
    const err = validarPermisos(valores);
    if (err) { setError(err); return; }
    setLoading(true);
    try {
      await updateDoc(doc(db, "Usuarios", viz.docId), valores);
      onClose();
    } catch(err) { setError("Error: " + err.message); setLoading(false); }
  }

  return (
    <Modal titulo={<><Icono nombre="lapiz" texto color="#a8842c" />Editar veedor</>} onClose={onClose} bloqueado={loading} isMobile={isMobile}>
      <div style={{ fontSize:13, color:"#4a6070", marginBottom:"1rem" }}>{viz.usuario || viz.email}</div>
      <CamposPermisos valores={valores} setValores={setValores} torneos={torneos} />
      {error && <div style={{ color:"#c0392b", fontSize:12, marginBottom:8 }}>{error}</div>}
      <div style={{ display:"flex", gap:8 }}>
        <button style={s.btn} onClick={guardar} disabled={loading}>{loading ? "Guardando..." : "Guardar cambios"}</button>
        <button style={{ ...s.btn, background:"#8a9eaa" }} onClick={onClose} disabled={loading}>Cancelar</button>
      </div>
    </Modal>
  );
}

const NUEVO_VACIO = { usuario:"", password:"", torneoId:"", estadosVisibles:["habilitado"], verCarnets:false, verDni:true };

function ModalNuevo({ torneos, isMobile, onClose, onCreado }) {
  const [valores, setValores] = useState(NUEVO_VACIO);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function crear() {
    if (!valores.usuario.trim() || !valores.password) { setError("Completá usuario y contraseña"); return; }
    const err = validarPermisos(valores);
    if (err) { setError(err); return; }
    setLoading(true); setError("");
    try {
      const usuario = valores.usuario.trim();
      const existe = await getDocs(query(collection(db, "Usuarios"), where("usuario", "==", usuario)));
      if (!existe.empty) { setError("El nombre de usuario ya está en uso. Elegí otro."); setLoading(false); return; }
      const email = generarEmail(usuario);
      // La cuenta se crea en la sesión secundaria: el administrador no cambia de sesión
      const cred = await createUserWithEmailAndPassword(authSecondary, email, valores.password);
      await signOut(authSecondary);
      // El registro se guarda con el uid como identificador (lo usan las reglas de seguridad)
      await setDoc(doc(db, "Usuarios", cred.user.uid), {
        usuario, email,
        Rol: "visualizador", rol: "visualizador",
        uid: cred.user.uid,
        activo: true,
        torneoId: valores.torneoId,
        estadosVisibles: valores.estadosVisibles,
        verCarnets: valores.verCarnets,
        verDni: valores.verDni,
      });
      onCreado();
    } catch(err) {
      const msg = err.code === "auth/email-already-in-use"
        ? "Ese nombre de usuario ya se usó antes (de un veedor eliminado). Elegí otro."
        : err.message;
      setError("Error: " + msg);
      setLoading(false);
    }
  }

  return (
    <Modal titulo={<><Icono nombre="ojo" texto color="#a8842c" />Nuevo veedor</>} onClose={onClose} bloqueado={loading} isMobile={isMobile} maxWidth={520}>
      <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap:12, marginBottom:"1rem" }}>
        <div>
          <label style={s.label}>Usuario</label>
          <input type="text" style={s.input} value={valores.usuario} onChange={e => setValores(prev => ({ ...prev, usuario:e.target.value }))} placeholder="ej: mesa2026" />
        </div>
        <div>
          <label style={s.label}>Contraseña</label>
          <CampoClave autoComplete="new-password" style={s.input} value={valores.password} onChange={e => setValores(prev => ({ ...prev, password:e.target.value }))} placeholder="Mínimo 6 caracteres" />
        </div>
      </div>
      <CamposPermisos valores={valores} setValores={setValores} torneos={torneos} />
      {error && <div style={{ color:"#c0392b", fontSize:12, marginBottom:8 }}>{error}</div>}
      <div style={{ display:"flex", gap:8 }}>
        <button style={s.btn} onClick={crear} disabled={loading}>{loading ? "Creando..." : "Crear veedor"}</button>
        <button style={{ ...s.btn, background:"#8a9eaa" }} onClick={onClose} disabled={loading}>Cancelar</button>
      </div>
    </Modal>
  );
}

// Lista de veedores (dentro de Usuarios.jsx). El rol interno es "visualizador".
export default function Visualizadores({ onCantidad }) {
  const isMobile = useIsMobile();
  const [visualizadores, setVisualizadores] = useState([]);
  const [torneos, setTorneos] = useState([]);
  const [mostrarNuevo, setMostrarNuevo] = useState(false);
  const [modalEditar, setModalEditar] = useState(null);
  const [modalCambiarPass, setModalCambiarPass] = useState(null);

  useEffect(() => { cargarDatos(); }, []);

  async function cargarDatos() {
    const [snapT, snapV] = await Promise.all([
      getDocs(collection(db, "torneos_carnet")),
      getDocs(query(collection(db, "Usuarios"), where("rol", "==", "visualizador"))),
    ]);
    setTorneos(snapT.docs.map(d => ({ id:d.id, ...d.data() })));
    onCantidad?.(snapV.size);
    setVisualizadores(snapV.docs.map(d => ({ docId:d.id, ...d.data() })).sort((a, b) => (a.usuario || "").localeCompare(b.usuario || "")));
  }

  async function toggleActivo(v) {
    await updateDoc(doc(db, "Usuarios", v.docId), { activo: v.activo === false });
    await cargarDatos();
  }

  async function eliminar(v) {
    if (!confirm(`¿Eliminar al veedor "${v.usuario || v.email}"?\n\nNo va a poder entrar más y su nombre de usuario no se va a poder volver a usar. Si solo querés suspenderlo, usá el interruptor "Activo".`)) return;
    await deleteDoc(doc(db, "Usuarios", v.docId));
    await cargarDatos();
  }

  function enviarWhatsapp(v) {
    const torneo = getNombreTorneo(v.torneoId);
    const msg = encodeURIComponent(`Hola! 👋\n\nTe enviamos tu acceso de solo lectura a *App-Carnet*${torneo !== "—" ? ` para *${torneo}*` : ""}:\n\n👤 Usuario: ${v.usuario || v.email}\n🔑 Contraseña: (la que te informamos)\n\n🔗 Ingresá en: ${window.location.origin}`);
    window.open(`https://wa.me/?text=${msg}`, "_blank");
  }

  function getNombreTorneo(id) {
    return torneos.find(t => t.id === id)?.nombre || "—";
  }

  function Permisos({ v }) {
    return (
      <div style={{ display:"flex", gap:4, flexWrap:"wrap" }}>
        {(v.estadosVisibles || []).length === 0
          ? <span style={{ fontSize:12, color:"#c0392b" }}>Ningún estado</span>
          : (v.estadosVisibles || []).map(e => (
              <span key={e} style={{ background:"#f5f0e8", borderRadius:4, padding:"2px 8px", fontSize:11, color:"#1e3a4a" }}>{etiquetaEstado(e)}</span>
            ))}
        {v.verCarnets && <span style={{ background:"#e8f5ee", borderRadius:4, padding:"2px 8px", fontSize:11, color:"#1a6e4a" }}><Icono nombre="carnet" texto />Carnets</span>}
        {v.verDni !== false && <span style={{ background:"#e8f0fe", borderRadius:4, padding:"2px 8px", fontSize:11, color:"#2563eb" }}><Icono nombre="carnet" texto />DNI</span>}
      </div>
    );
  }

  function Acciones({ v }) {
    return (
      <div style={{ display:"flex", gap:6, justifyContent: isMobile ? "flex-start" : "center", flexWrap:"wrap" }}>
        <button style={s.btnSm("#1e3a4a")} onClick={() => setModalEditar(v)}><Icono nombre="lapiz" texto />Editar</button>
        <button style={s.btnSm("#4a6070")} onClick={() => setModalCambiarPass(v)} title="Cambiar contraseña"><Icono nombre="llave" tam="1.2em" color="currentColor" /></button>
        <button style={s.btnSm("#25D366")} onClick={() => enviarWhatsapp(v)} title="Enviar acceso por WhatsApp"><Icono nombre="whatsapp" tam="1.2em" color="currentColor" /></button>
        <button style={s.btnSm("#c0392b")} onClick={() => eliminar(v)} title="Eliminar"><Icono nombre="basura" tam="1.2em" color="currentColor" /></button>
      </div>
    );
  }

  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1rem", gap:8, flexWrap:"wrap" }}>
        <div style={{ fontSize:13, color:"#8a9eaa", flex:"1 1 220px" }}>Solo miran: eligen un equipo y ven sus jugadores, sin cambiar nada.</div>
        <button style={s.btn} onClick={() => setMostrarNuevo(true)}>+ Nuevo veedor</button>
      </div>

      {isMobile ? (
        <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
          {visualizadores.length === 0 && (
            <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem", background:"white", borderRadius:12, border:"1px solid #ede5d5" }}>No hay veedores todavía.</div>
          )}
          {visualizadores.map(v => (
            <div key={v.docId} style={{ background:"white", borderRadius:12, border:"1px solid #ede5d5", padding:"12px 14px", opacity: v.activo === false ? 0.6 : 1 }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, marginBottom:6 }}>
                <div>
                  <div style={{ fontWeight:600, color:"#1e3a4a", fontSize:14 }}>{v.usuario || v.email}</div>
                  <div style={{ fontSize:12, color:"#8a9eaa" }}>{getNombreTorneo(v.torneoId)}</div>
                </div>
                <Switch value={v.activo !== false} onChange={() => toggleActivo(v)} />
              </div>
              <div style={{ marginBottom:8 }}><Permisos v={v} /></div>
              <Acciones v={v} />
            </div>
          ))}
        </div>
      ) : (
        <div style={{ background:"white", borderRadius:12, border:"1px solid #ede5d5", overflow:"hidden" }}>
          <table style={{ width:"100%", borderCollapse:"collapse" }}>
            <thead style={{ background:"#f5f0e8" }}>
              <tr>
                <th style={s.th}>Usuario</th>
                <th style={s.th}>Torneo</th>
                <th style={s.th}>Puede ver</th>
                <th style={{ ...s.th, textAlign:"center" }}>Activo</th>
                <th style={{ ...s.th, textAlign:"center" }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {visualizadores.length === 0 && (
                <tr><td colSpan={5} style={{ ...s.td, textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>No hay veedores todavía.</td></tr>
              )}
              {visualizadores.map(v => (
                <tr key={v.docId} style={{ opacity: v.activo === false ? 0.6 : 1 }}>
                  <td style={{ ...s.td, fontWeight:600 }}>{v.usuario || v.email}</td>
                  <td style={s.td}>{getNombreTorneo(v.torneoId)}</td>
                  <td style={s.td}><Permisos v={v} /></td>
                  <td style={{ ...s.td, textAlign:"center" }}>
                    <div style={{ display:"flex", justifyContent:"center" }}>
                      <Switch value={v.activo !== false} onChange={() => toggleActivo(v)} />
                    </div>
                  </td>
                  <td style={{ ...s.td, textAlign:"center" }}><Acciones v={v} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {mostrarNuevo && (
        <ModalNuevo
          torneos={torneos}
          isMobile={isMobile}
          onClose={() => setMostrarNuevo(false)}
          onCreado={async () => { setMostrarNuevo(false); await cargarDatos(); }}
        />
      )}

      {modalEditar && (
        <ModalEditar
          viz={modalEditar}
          torneos={torneos}
          isMobile={isMobile}
          onClose={() => { setModalEditar(null); cargarDatos(); }}
        />
      )}

      {modalCambiarPass && (
        <ModalCambiarPassword
          usuario={modalCambiarPass}
          isMobile={isMobile}
          onClose={() => setModalCambiarPass(null)}
        />
      )}
    </div>
  );
}
