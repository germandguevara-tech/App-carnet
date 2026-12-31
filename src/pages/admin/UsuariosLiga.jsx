import { useState, useEffect } from "react";
import { db, authSecondary } from "../../firebase";
import { collection, getDocs, doc, setDoc, updateDoc, deleteDoc, query, where } from "firebase/firestore";
import { createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { PERMISOS_LIGA, PERMISO_CERRADA } from "../../utils/permisosLiga";
import { ordenarPorNombre } from "../../utils/texto";
import { generarEmail, s, useIsMobile, Modal, Switch, ModalCambiarPassword } from "./Visualizadores";
import Icono from "../../components/Icono";
import CampoClave from "../../components/CampoClave";

const NUEVO = { usuario:"", password:"", torneoIds:[], permisos:["inscribir"] };
const alternar = (lista, id) => lista.includes(id) ? lista.filter(x => x !== id) : [...lista, id];

function Tilde({ checked, onChange, label, ayuda }) {
  return (
    <label style={{ display:"flex", alignItems:"flex-start", gap:9, cursor:"pointer", fontSize:13, color:"#1e3a4a", padding:"6px 0" }}>
      <input type="checkbox" checked={checked} onChange={onChange} style={{ marginTop:2, flexShrink:0 }} />
      <span><strong style={{ fontWeight:600 }}>{label}</strong>{ayuda && <span style={{ display:"block", fontSize:12, color:"#8a9eaa", marginTop:1 }}>{ayuda}</span>}</span>
    </label>
  );
}

function validar(v) {
  if (v.torneoIds.length === 0) return "Tildá al menos un torneo";
  if (!PERMISOS_LIGA.some(p => v.permisos.includes(p.id))) return "Tildá al menos una acción";
  return "";
}

// Alta y edición: al editar no se cambian ni el usuario ni la contraseña (la clave tiene su botón)
function ModalUsuario({ usuario, torneos, isMobile, onClose, onGuardado }) {
  const [v, setV] = useState(usuario ? { torneoIds: usuario.torneoIds || [], permisos: usuario.permisos || [] } : NUEVO);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const opciones = ordenarPorNombre(torneos.filter(t => t.estado !== "archivado"));

  async function guardar() {
    if (!usuario && (!v.usuario.trim() || !v.password)) { setError("Completá usuario y contraseña"); return; }
    if (!usuario && v.password.length < 6) { setError("La contraseña tiene que tener al menos 6 caracteres"); return; }
    // Los torneos archivados o borrados se sacan al guardar
    const datos = { torneoIds: v.torneoIds.filter(id => opciones.some(t => t.id === id)), permisos: v.permisos };
    const err = validar(datos);
    if (err) { setError(err); return; }
    setLoading(true); setError("");
    try {
      if (usuario) {
        await updateDoc(doc(db, "Usuarios", usuario.docId), datos);
      } else {
        const nombre = v.usuario.trim();
        const email = generarEmail(nombre);
        if (email.startsWith("@")) { setError("El usuario tiene que tener letras o números"); setLoading(false); return; }
        const existe = await getDocs(query(collection(db, "Usuarios"), where("usuario", "==", nombre)));
        if (!existe.empty) { setError("El nombre de usuario ya está en uso. Elegí otro."); setLoading(false); return; }
        // La cuenta se crea en la sesión secundaria: el administrador no cambia de sesión
        const cred = await createUserWithEmailAndPassword(authSecondary, email, v.password);
        await signOut(authSecondary);
        await setDoc(doc(db, "Usuarios", cred.user.uid), { usuario: nombre, email, Rol:"liga", rol:"liga", uid: cred.user.uid, activo: true, ...datos });
      }
      onGuardado();
    } catch (e) {
      setError(e.code === "auth/email-already-in-use" ? "Ese nombre de usuario ya se usó antes. Elegí otro." : "Error: " + e.message);
      setLoading(false);
    }
  }

  return (
    <Modal titulo={<><Icono nombre={usuario ? "lapiz" : "persona"} texto color="#a8842c" />{usuario ? "Editar usuario Liga" : "Nuevo usuario Liga"}</>} onClose={onClose} bloqueado={loading} isMobile={isMobile} maxWidth={520}>
      {usuario ? <div style={{ fontSize:13, color:"#4a6070", marginBottom:"1rem" }}>{usuario.usuario}</div> : (
        <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap:12, marginBottom:"1rem" }}>
          <div>
            <label style={s.label}>Usuario</label>
            <input type="text" autoComplete="off" style={s.input} value={v.usuario} onChange={e => setV({ ...v, usuario:e.target.value })} placeholder="ej: liga2027" />
          </div>
          <div>
            <label style={s.label}>Contraseña</label>
            <CampoClave autoComplete="new-password" style={s.input} value={v.password} onChange={e => setV({ ...v, password:e.target.value })} placeholder="Mínimo 6 caracteres" />
          </div>
        </div>
      )}
      <div style={{ marginBottom:"1rem" }}>
        <div style={s.label}>Torneos en los que trabaja</div>
        {opciones.length === 0 && <div style={{ fontSize:13, color:"#8a9eaa" }}>No hay torneos vigentes.</div>}
        {opciones.map(t => <Tilde key={t.id} checked={v.torneoIds.includes(t.id)} onChange={() => setV({ ...v, torneoIds: alternar(v.torneoIds, t.id) })} label={`${t.nombre}${t.estado !== "activo" ? " (cerrado)" : ""}`} />)}
      </div>
      <div style={{ marginBottom:"1.25rem" }}>
        <div style={s.label}>Qué puede hacer</div>
        {PERMISOS_LIGA.map(p => <Tilde key={p.id} checked={v.permisos.includes(p.id)} onChange={() => setV({ ...v, permisos: alternar(v.permisos, p.id) })} label={p.label} ayuda={p.ayuda} />)}
        <div style={{ borderTop:"1px solid #ede5d5", marginTop:6, paddingTop:4 }}>
          <Tilde checked={v.permisos.includes(PERMISO_CERRADA.id)} onChange={() => setV({ ...v, permisos: alternar(v.permisos, PERMISO_CERRADA.id) })} label={PERMISO_CERRADA.label} ayuda={PERMISO_CERRADA.ayuda} />
        </div>
      </div>
      {error && <div style={{ color:"#c0392b", fontSize:12, marginBottom:8 }}>{error}</div>}
      <div style={{ display:"flex", gap:8 }}>
        <button style={s.btn} onClick={guardar} disabled={loading}>{loading ? "Guardando..." : usuario ? "Guardar cambios" : "Crear usuario"}</button>
        <button style={{ ...s.btn, background:"#8a9eaa" }} onClick={onClose} disabled={loading}>Cancelar</button>
      </div>
    </Modal>
  );
}

// Lista de usuarios Liga (dentro de Usuarios.jsx)
export default function UsuariosLiga({ onCantidad }) {
  const isMobile = useIsMobile();
  const [usuarios, setUsuarios] = useState(null);
  const [torneos, setTorneos] = useState([]);
  const [modal, setModal] = useState(null); // "nuevo" o el usuario a editar
  const [modalPass, setModalPass] = useState(null);

  useEffect(() => { cargarDatos(); }, []);

  async function cargarDatos() {
    const [snapT, snapU] = await Promise.all([
      getDocs(collection(db, "torneos_carnet")),
      getDocs(query(collection(db, "Usuarios"), where("rol", "==", "liga"))),
    ]);
    setTorneos(snapT.docs.map(d => ({ id:d.id, ...d.data() })));
    onCantidad?.(snapU.size);
    setUsuarios(snapU.docs.map(d => ({ docId:d.id, ...d.data() })).sort((a, b) => (a.usuario || "").localeCompare(b.usuario || "")));
  }

  async function toggleActivo(u) {
    await updateDoc(doc(db, "Usuarios", u.docId), { activo: u.activo === false });
    await cargarDatos();
  }

  async function eliminar(u) {
    if (!confirm(`¿Eliminar al usuario "${u.usuario}"?\n\nNo va a poder entrar más y su nombre de usuario no se va a poder volver a usar. Los jugadores que inscribió quedan.\n\nSi solo querés suspenderlo, usá el interruptor "Activo".`)) return;
    await deleteDoc(doc(db, "Usuarios", u.docId));
    await cargarDatos();
  }

  function enviarWhatsapp(u) {
    const msg = encodeURIComponent(`Hola! 👋\n\nTe enviamos tu acceso de *Liga* a *App-Carnet*:\n\n👤 Usuario: ${u.usuario}\n🔑 Contraseña: (la que te informamos)\n\n🔗 Ingresá en: ${window.location.origin}`);
    window.open(`https://wa.me/?text=${msg}`, "_blank");
  }

  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1rem", gap:8, flexWrap:"wrap" }}>
        <div style={{ fontSize:13, color:"#8a9eaa", flex:"1 1 220px" }}>Fichan en nombre de los clubes: eligen el equipo y hacen solo lo que les tildes.</div>
        <button style={s.btn} onClick={() => setModal("nuevo")}>+ Nuevo usuario Liga</button>
      </div>

      {usuarios?.length === 0 && (
        <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem", background:"white", borderRadius:12, border:"1px solid #ede5d5" }}>No hay usuarios Liga todavía.</div>
      )}
      <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
        {(usuarios || []).map(u => {
          const nombres = (u.torneoIds || []).map(id => torneos.find(t => t.id === id)).filter(t => t && t.estado !== "archivado").map(t => t.nombre);
          return (
            <div key={u.docId} style={{ background:"white", borderRadius:12, border:"1px solid #ede5d5", padding:"12px 14px", opacity: u.activo === false ? 0.6 : 1 }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8, marginBottom:8 }}>
                <div style={{ minWidth:0 }}>
                  <div style={{ fontWeight:600, color:"#1e3a4a", fontSize:14, overflowWrap:"anywhere" }}>{u.usuario}{u.activo === false && <span style={{ color:"#c0392b", fontWeight:400, fontSize:12 }}> · suspendido</span>}</div>
                  <div style={{ fontSize:12, color: nombres.length ? "#8a9eaa" : "#c0392b" }}>{nombres.join(" · ") || "Sin torneos vigentes: editalo para elegir uno"}</div>
                </div>
                <Switch value={u.activo !== false} onChange={() => toggleActivo(u)} />
              </div>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:10, flexWrap:"wrap" }}>
                <div style={{ display:"flex", gap:4, flexWrap:"wrap" }}>
                  {PERMISOS_LIGA.filter(p => (u.permisos || []).includes(p.id)).map(p => <span key={p.id} style={{ background:"#e8f5ee", borderRadius:4, padding:"2px 8px", fontSize:11, color:"#1a6e4a" }}>{p.corto}</span>)}
                  {(u.permisos || []).includes(PERMISO_CERRADA.id) && <span style={{ background:"#fff8e1", borderRadius:4, padding:"2px 8px", fontSize:11, color:"#7a5c00" }}>{PERMISO_CERRADA.corto}</span>}
                </div>
                <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                  <button style={s.btnSm("#1e3a4a")} onClick={() => setModal(u)}><Icono nombre="lapiz" texto />Editar</button>
                  <button style={s.btnSm("#4a6070")} onClick={() => setModalPass(u)} title="Cambiar contraseña"><Icono nombre="llave" tam="1.2em" color="currentColor" /></button>
                  <button style={s.btnSm("#25D366")} onClick={() => enviarWhatsapp(u)} title="Enviar acceso por WhatsApp"><Icono nombre="whatsapp" tam="1.2em" color="currentColor" /></button>
                  <button style={s.btnSm("#c0392b")} onClick={() => eliminar(u)} title="Eliminar"><Icono nombre="basura" tam="1.2em" color="currentColor" /></button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {modal && <ModalUsuario usuario={modal === "nuevo" ? null : modal} torneos={torneos} isMobile={isMobile} onClose={() => setModal(null)} onGuardado={() => { setModal(null); cargarDatos(); }} />}
      {modalPass && <ModalCambiarPassword usuario={modalPass} isMobile={isMobile} onClose={() => setModalPass(null)} />}
    </div>
  );
}
