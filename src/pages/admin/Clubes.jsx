import { useState, useEffect, useRef } from "react";
import { db, authSecondary, functions } from "../../firebase";
import { collection, addDoc, getDocs, doc, setDoc, updateDoc, deleteDoc, orderBy, query, where, limit } from "firebase/firestore";
import { ordenarPorNombre } from "../../utils/texto";
import { createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { subirFotoADrive, urlVisualizacion, eliminarArchivosDeDrive, idDeUrlDrive, renombrarCarpetaEnDrive, renombrarArchivoPorId } from "../../utils/drive";
import { inicioIncorporaciones, maxIncorporaciones, usoIncorporaciones, jugadoresDelClub } from "../../utils/inscripcion";
import { ordenarCategorias } from "../../utils/categorias";
import Icono from "../../components/Icono";
import CampoClave from "../../components/CampoClave";

const s = {
  titulo: { fontSize:22, fontWeight:600, color:"#1e3a4a", margin:0 },
  btn: { background:"#1e3a4a", color:"white", border:"none", borderRadius:8, padding:"9px 18px", fontSize:13, fontWeight:600, cursor:"pointer" },
  btnSm: (color) => ({ background:color, color:"white", border:"none", borderRadius:6, padding:"4px 10px", fontSize:11, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }),
  input: { width:"100%", padding:"9px 12px", border:"1.5px solid #ede5d5", borderRadius:8, fontSize:13, outline:"none", boxSizing:"border-box" },
  inputSm: { padding:"8px 12px", border:"1.5px solid #ede5d5", borderRadius:8, fontSize:13, outline:"none" },
  label: { fontSize:11, color:"#4a6070", fontWeight:600, textTransform:"uppercase", letterSpacing:"0.8px", display:"block", marginBottom:4 },
  card: { background:"white", borderRadius:12, padding:"1.25rem 1.5rem", border:"1px solid #ede5d5", marginBottom:"1rem" },
  th: { padding:"10px 14px", fontSize:11, fontWeight:600, color:"#8a9eaa", textTransform:"uppercase", letterSpacing:"0.6px", textAlign:"left", borderBottom:"1px solid #ede5d5", whiteSpace:"nowrap" },
  td: { padding:"12px 14px", fontSize:13, color:"#1e3a4a", borderBottom:"1px solid #f5f0e8", verticalAlign:"middle" },
};

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 768);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 768px)");
    const handler = e => setIsMobile(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return isMobile;
}

function generarNombreLogo(nombre) {
  return nombre
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z0-9\s\-]/g, "")
    .trim() + ".jpg";
}

function generarEmail(usuario) {
  return usuario.trim().toLowerCase()
    .replace(/\s+/g, "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "") + "@app-carnet.com";
}

// Crea la cuenta de acceso en una sesión secundaria, para que el administrador
// no quede logueado como el usuario nuevo.
async function crearCuenta(email, password) {
  const cred = await createUserWithEmailAndPassword(authSecondary, email, password);
  await signOut(authSecondary);
  return cred;
}
function Switch({ value, onChange }) {
  return (
    <div onClick={onChange} style={{ width:44, height:24, borderRadius:12, background: value ? "#1a6e4a" : "#ced4da", cursor:"pointer", position:"relative", transition:"background 0.2s", flexShrink:0 }}>
      <div style={{ position:"absolute", top:3, left: value ? 23 : 3, width:18, height:18, borderRadius:"50%", background:"white", transition:"left 0.2s", boxShadow:"0 1px 3px rgba(0,0,0,0.2)" }} />
    </div>
  );
}

// Etiqueta en lugar del interruptor cuando la opción la define el torneo
function PorTorneo({ texto }) {
  return <span title="Se cambia desde la pestaña Torneos" style={{ fontSize:11, color:"#8a9eaa", whiteSpace:"nowrap" }}>{texto}</span>;
}

function MenuAcciones({ club, torneo, mostrarInscripcionEspecial, abierto, onAbrir, onCerrar, onUsuarios, onWhatsapp, onToggle }) {
  const ref = useRef(null);

  useEffect(() => {
    if (!abierto) return;
    function handleClickFuera(e) {
      if (ref.current && !ref.current.contains(e.target)) onCerrar();
    }
    document.addEventListener("mousedown", handleClickFuera);
    return () => document.removeEventListener("mousedown", handleClickFuera);
  }, [abierto]);

  const itemStyle = { display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, padding:"10px 14px", fontSize:13, color:"#1e3a4a", cursor:"pointer" };

  return (
    <div ref={ref} style={{ position:"relative", display:"inline-block" }}>
      <button
        onClick={() => (abierto ? onCerrar() : onAbrir())}
        style={{ background:"#f5f0e8", border:"none", borderRadius:8, width:32, height:32, fontSize:18, fontWeight:700, color:"#1e3a4a", cursor:"pointer", lineHeight:1 }}
      >⋯</button>
      {abierto && (
        <div style={{ position:"absolute", top:"calc(100% + 4px)", right:0, background:"white", borderRadius:10, boxShadow:"0 4px 16px rgba(0,0,0,0.18)", border:"1px solid #ede5d5", minWidth:190, zIndex:50, overflow:"hidden" }}>
          <div style={itemStyle} onClick={() => { onUsuarios(); onCerrar(); }}>
            <span><Icono nombre="personas" texto />Usuarios</span>
          </div>
          <div style={itemStyle} onClick={e => e.stopPropagation()}>
            <span><Icono nombre="imagen" texto />Galería</span>
            {torneo?.permitirGaleria === true
              ? <PorTorneo texto="✓ Por torneo" />
              : <Switch value={club.permitirGaleria} onChange={() => onToggle(club.id, "permitirGaleria", club.permitirGaleria)} />}
          </div>
          <div style={itemStyle} onClick={e => e.stopPropagation()}>
            <span><Icono nombre="carnet" texto />Carnets</span>
            {torneo?.carnetsActivos === false
              ? <PorTorneo texto="Apagados en torneo" />
              : <Switch value={club.carnetsActivos !== false} onChange={() => onToggle(club.id, "carnetsActivos", club.carnetsActivos !== false)} />}
          </div>
          {mostrarInscripcionEspecial && (
            <div style={itemStyle} onClick={e => e.stopPropagation()}>
              <span><Icono nombre="estrella" texto />Insc. especial</span>
              <Switch value={club.inscripcionEspecial === true} onChange={() => onToggle(club.id, "inscripcionEspecial", club.inscripcionEspecial === true)} />
            </div>
          )}
          <div style={itemStyle} onClick={() => { onWhatsapp(); onCerrar(); }}>
            <span><Icono nombre="whatsapp" texto />Enviar WhatsApp</span>
          </div>
        </div>
      )}
    </div>
  );
}

function ModalCambiarPassword({ usuario, onClose }) {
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
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1100 }}>
      <div style={{ background:"white", borderRadius:16, padding:"2rem", width:"100%", maxWidth:380 }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.25rem" }}>
          <div style={{ fontSize:16, fontWeight:600, color:"#1e3a4a" }}><Icono nombre="llave" texto color="#a8842c" />Cambiar contraseña</div>
          <button onClick={onClose} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:"#8a9eaa" }}>×</button>
        </div>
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
      </div>
    </div>
  );
}

function ModalUsuarios({ club, onClose, torneos }) {
  const [usuarios, setUsuarios] = useState([]);
  const [form, setForm] = useState({ usuario:"", password:"" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [modalCambiarPass, setModalCambiarPass] = useState(null);

  useEffect(() => { cargarUsuarios(); }, []);

  async function cargarUsuarios() {
    const snap = await getDocs(query(collection(db, "Usuarios"), where("clubId", "==", club.uid)));
    setUsuarios(snap.docs.map(d => ({ docId:d.id, ...d.data() })));
  }

  async function agregarUsuario() {
    if (!form.usuario || !form.password) { setError("Completá usuario y contraseña"); return; }
    setLoading(true); setError("");
    try {
      const existe = await getDocs(query(collection(db, "Usuarios"), where("usuario", "==", form.usuario)));
      if (!existe.empty) { setError("El nombre de usuario ya está en uso. Elegí otro."); setLoading(false); return; }
      const email = generarEmail(form.usuario);
      const cred = await crearCuenta(email, form.password);
      // El registro se guarda con el uid como identificador: así las reglas de seguridad
      // saben a qué club pertenece este usuario
      await setDoc(doc(db, "Usuarios", cred.user.uid), {
        usuario: form.usuario,
        email,
        Rol: "club", rol: "club",
        Nombre: club.nombre,
        uid: cred.user.uid,
        clubId: club.uid,
        activo: true
      });
      setForm({ usuario:"", password:"" });
      await cargarUsuarios();
    } catch(err) { setError("Error: " + err.message); }
    setLoading(false);
  }

  async function toggleActivo(docId, actual) {
    await updateDoc(doc(db, "Usuarios", docId), { activo: !actual });
    await cargarUsuarios();
  }

  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000 }}>
      <div style={{ background:"white", borderRadius:16, padding:"2rem", width:"100%", maxWidth:560, maxHeight:"80vh", overflowY:"auto" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.25rem" }}>
          <div style={{ fontSize:18, fontWeight:600, color:"#1e3a4a" }}><Icono nombre="personas" texto color="#a8842c" />Usuarios — {club.nombre}</div>
          <button onClick={onClose} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:"#8a9eaa" }}>×</button>
        </div>

        <div style={{ background:"#f5f0e8", borderRadius:10, padding:"1rem", marginBottom:"1.25rem" }}>
          <div style={{ fontSize:12, color:"#4a6070", fontWeight:600, textTransform:"uppercase", letterSpacing:"0.8px", marginBottom:10 }}>Agregar usuario</div>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:10 }}>
            <div>
              <label style={s.label}>Usuario</label>
              <input style={s.input} type="text" value={form.usuario} onChange={e => setForm({...form, usuario:e.target.value})} placeholder="ej: independiente2026" />
            </div>
            <div>
              <label style={s.label}>Contraseña</label>
              <CampoClave autoComplete="new-password" style={s.input} value={form.password} onChange={e => setForm({...form, password:e.target.value})} placeholder="Mínimo 6 caracteres" />
            </div>
          </div>
          {error && <div style={{ color:"#c0392b", fontSize:12, marginBottom:8 }}>{error}</div>}
          <button style={s.btn} onClick={agregarUsuario} disabled={loading}>{loading ? "Creando..." : "Agregar usuario"}</button>
        </div>

        <div style={{ fontSize:12, color:"#4a6070", fontWeight:600, textTransform:"uppercase", letterSpacing:"0.8px", marginBottom:8 }}>Usuarios del club</div>
        {usuarios.length === 0 && <div style={{ fontSize:13, color:"#8a9eaa", padding:"1rem 0" }}>No hay usuarios todavía.</div>}
        {usuarios.map(u => (
          <div key={u.docId} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 0", borderBottom:"1px solid #f5f0e8" }}>
            <div>
              <div style={{ fontSize:13, fontWeight:500, color:"#1e3a4a" }}>{u.usuario || u.email}</div>
              <div style={{ fontSize:11, color: u.activo !== false ? "#1a6e4a" : "#c0392b" }}>
                {u.activo !== false ? "Activo" : "Desactivado"}
              </div>
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              <button style={s.btnSm("#4a6070")} onClick={() => setModalCambiarPass(u)}><Icono nombre="llave" texto />Contraseña</button>
              <Switch value={u.activo !== false} onChange={() => toggleActivo(u.docId, u.activo !== false)} />
            </div>
          </div>
        ))}
      </div>
      {modalCambiarPass && (
        <ModalCambiarPassword
          usuario={modalCambiarPass}
          onClose={() => setModalCambiarPass(null)}
        />
      )}
    </div>
  );
}

// Lugares extra de mitad de año para un club (por ejemplo, por una lesión). Se guardan en el
// torneo, así no pasan a la edición siguiente. extra: { categoriaId: cantidad }
function LugaresExtra({ club, torneo, extra, onChange }) {
  const [filas, setFilas] = useState(null); // [{ id, nombre, base, usadas }]
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const [snapCats, jugadores] = await Promise.all([
        getDocs(collection(db, "categorias_carnet")),
        jugadoresDelClub(club.uid, club.torneoId),
      ]);
      const ids = (torneo.categorias || []).map(c => typeof c === "string" ? c : c.id);
      const categorias = ordenarCategorias(snapCats.docs.map(d => ({ id:d.id, ...d.data() })).filter(c => ids.includes(c.id)));
      const uso = usoIncorporaciones({ torneo, categorias, clubId: club.uid, jugadores });
      const sinExtras = { ...torneo, incorporacionesExtra: {} };
      setFilas(categorias
        .map(c => ({ id:c.id, nombre:c.nombre, base: maxIncorporaciones(sinExtras, c, club.uid), usadas: uso.find(u => u.id === c.id)?.usadas || 0 }))
        .filter(c => c.base !== null));
    })().catch(e => setError("No se pudieron cargar las incorporaciones: " + e.message));
  }, [club.uid, club.torneoId, torneo]);

  return (
    <div style={{ marginBottom:"1.25rem" }}>
      <label style={{ ...s.label, marginBottom:2 }}>Lugares extra de mitad de año</label>
      <div style={{ fontSize:12, color:"#8a9eaa", marginBottom:8 }}>Se suman a las incorporaciones del torneo, solo para este club.</div>
      {error ? <div style={{ fontSize:12, color:"#c0392b" }}>{error}</div>
        : !filas ? <div style={{ fontSize:12, color:"#8a9eaa" }}>Cargando...</div>
        : filas.length === 0 ? <div style={{ fontSize:12, color:"#8a9eaa" }}>El torneo todavía no tiene cargado cuántas incorporaciones se permiten.</div>
        : (
          <div style={{ border:"1px solid #ede5d5", borderRadius:8, maxHeight:220, overflowY:"auto" }}>
            {filas.map(f => (
              <div key={f.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 12px", borderBottom:"1px solid #f5f0e8", fontSize:13, color:"#1e3a4a" }}>
                <strong style={{ flex:1, minWidth:0 }}>{f.nombre}</strong>
                <span style={{ fontSize:12, color:"#8a9eaa", whiteSpace:"nowrap" }}>usó {f.usadas} de {f.base + (parseInt(extra[f.id]) || 0)}</span>
                <input type="number" min="0" aria-label={`Lugares extra en ${f.nombre}`} placeholder="+0" value={extra[f.id] ?? ""}
                  onChange={e => onChange({ ...extra, [f.id]: e.target.value })}
                  style={{ width:58, padding:"5px 6px", border:"1.5px solid #ede5d5", borderRadius:6, fontSize:13, outline:"none", boxSizing:"border-box" }} />
              </div>
            ))}
          </div>
        )}
    </div>
  );
}

function ModalEditarClub({ club, torneos, onClose }) {
  const torneo = torneos.find(t => t.id === club.torneoId);
  const [extra, setExtra] = useState(torneo?.incorporacionesExtra?.[club.uid] || {});
  const [extraCambiado, setExtraCambiado] = useState(false);
  const [nombre, setNombre] = useState(club.nombre);
  const [archivo, setArchivo] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function handleFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    setArchivo(file);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(file));
  }

  async function guardar() {
    if (!nombre.trim()) { setError("El nombre no puede estar vacío"); return; }
    setLoading(true);
    try {
      const nombreNuevo = nombre.trim();
      const nombreViejo = (club.nombre || "").trim();
      const avisos = [];
      if (nombreNuevo !== nombreViejo) {
        const snapC = await getDocs(query(collection(db, "clubes_carnet"), where("torneoId", "==", club.torneoId)));
        if (snapC.docs.some(d => d.id !== club.id && (d.data().nombre || "").trim().toLowerCase() === nombreNuevo.toLowerCase())) {
          setError("Ya existe un club con ese nombre en este torneo.");
          setLoading(false);
          return;
        }
        // Se renombra la carpeta del club en cada torneo donde la tiene (el actual y los de sus jugadores)
        const snapJ = await getDocs(query(collection(db, "jugadores_carnet"), where("clubId", "==", club.uid)));
        const nombreTorneo = id => (torneos.find(t => t.id === id)?.nombre || "").trim();
        const carpetasTorneo = new Set([nombreTorneo(club.torneoId)].filter(Boolean));
        const conCarpetaGuardada = []; // jugadores transferidos: guardan la carpeta con el nombre del club
        snapJ.docs.forEach(d => {
          const j = d.data();
          if (j.carpetaDrive?.torneoNombre) {
            if ((j.carpetaDrive.clubNombre || "").trim() === nombreViejo) {
              carpetasTorneo.add(j.carpetaDrive.torneoNombre.trim());
              conCarpetaGuardada.push(d);
            }
          } else if (nombreTorneo(j.torneoId)) {
            carpetasTorneo.add(nombreTorneo(j.torneoId));
          }
        });
        const renombradas = new Set();
        for (const tn of carpetasTorneo) {
          const res = await renombrarCarpetaEnDrive({ torneoNombre: tn, nombreActual: nombreViejo, nombreNuevo });
          if (res?.ok) renombradas.add(tn);
          else avisos.push(`Carpeta en "${tn}": ${res?.error || "error desconocido"}`);
        }
        await Promise.all(conCarpetaGuardada
          .filter(d => renombradas.has(d.data().carpetaDrive.torneoNombre.trim()))
          .map(d => updateDoc(d.ref, { "carpetaDrive.clubNombre": nombreNuevo })));
        // El logo también lleva el nombre del club
        const idLogo = idDeUrlDrive(club.logoUrl);
        if (!archivo && idLogo) {
          const res = await renombrarArchivoPorId(idLogo, generarNombreLogo(nombreNuevo)).catch(err => ({ ok:false, error: err.message }));
          if (!res?.ok) avisos.push(`Logo: ${res?.error || "error desconocido"}`);
        }
      }
      const updates = { nombre: nombreNuevo };
      if (archivo) {
        const { url } = await subirFotoADrive({
          archivo,
          nombreArchivo: generarNombreLogo(nombre.trim()),
          torneoNombre: "Logos",
          clubNombre: "",
        });
        updates.logoUrl = url;
      }
      await updateDoc(doc(db, "clubes_carnet", club.id), updates);
      if (extraCambiado) {
        const limpio = Object.fromEntries(Object.entries(extra).map(([id, n]) => [id, parseInt(n) || 0]).filter(([, n]) => n > 0));
        await updateDoc(doc(db, "torneos_carnet", club.torneoId), { [`incorporacionesExtra.${club.uid}`]: limpio });
      }
      // El logo anterior va a la papelera de Drive (si es otro archivo)
      const idViejo = idDeUrlDrive(club.logoUrl);
      if (archivo && idViejo && idViejo !== idDeUrlDrive(updates.logoUrl)) {
        await eliminarArchivosDeDrive([club.logoUrl]);
      }
      if (preview) URL.revokeObjectURL(preview);
      if (avisos.length > 0) {
        alert(
          "⚠️ El club se guardó, pero no se pudo renombrar en Drive:\n\n" +
          avisos.map(a => `• ${a}`).join("\n") +
          `\n\nRevisá en Drive y renombrá a mano "${nombreViejo}" → "${nombreNuevo}".`
        );
      }
      onClose();
    } catch(err) { setError("Error: " + err.message); }
    setLoading(false);
  }

  // Solo se puede eliminar un club sin jugadores (por ejemplo, creado por error).
  // Sus usuarios quedan desactivados: las cuentas de acceso no se pueden borrar desde la app.
  async function eliminar() {
    setLoading(true); setError("");
    try {
      const snapJ = await getDocs(query(collection(db, "jugadores_carnet"), where("clubId", "==", club.uid), limit(1)));
      if (!snapJ.empty) {
        setError("No se puede eliminar: el club tiene jugadores inscriptos (en este torneo o en uno anterior). Si no tiene que entrar más, desactivá sus usuarios.");
        setLoading(false);
        return;
      }
      if (!confirm(`¿Eliminar el club "${club.nombre}"?\n\nSus usuarios quedan desactivados y el logo va a la papelera de Drive. No se puede deshacer.`)) {
        setLoading(false);
        return;
      }
      const snapU = await getDocs(query(collection(db, "Usuarios"), where("clubId", "==", club.uid)));
      await Promise.all(snapU.docs.map(d => updateDoc(d.ref, { activo: false })));
      await deleteDoc(doc(db, "clubes_carnet", club.id));
      await eliminarArchivosDeDrive([club.logoUrl]);
      onClose();
    } catch(err) { setError("Error: " + err.message); }
    setLoading(false);
  }

  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000 }}>
      <div style={{ background:"white", borderRadius:16, padding:"2rem", width:"100%", maxWidth:464, maxHeight:"92vh", overflowY:"auto", boxSizing:"border-box" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.25rem" }}>
          <div style={{ fontSize:16, fontWeight:600, color:"#1e3a4a" }}><Icono nombre="lapiz" texto color="#a8842c" />Editar club</div>
          <button onClick={onClose} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:"#8a9eaa" }}>×</button>
        </div>

        <div style={{ marginBottom:"1.25rem" }}>
          <label style={s.label}>Nombre del club</label>
          <input
            style={s.input}
            value={nombre}
            onChange={e => { setNombre(e.target.value); setError(""); }}
            placeholder="Nombre del club"
          />
        </div>

        <div style={{ marginBottom:"1.25rem" }}>
          <label style={s.label}>Logo del club</label>
          <div style={{ display:"flex", alignItems:"center", gap:12 }}>
            {(preview || club.logoUrl) && (
              <img
                src={preview || urlVisualizacion(club.logoUrl, 200)}
                style={{ width:48, height:48, borderRadius:"50%", objectFit:"cover", border:"2px solid #ede5d5", flexShrink:0 }}
              />
            )}
            <input type="file" accept="image/*" onChange={handleFile} style={{ fontSize:13 }} />
          </div>
        </div>

        {inicioIncorporaciones(torneo) && (
          <LugaresExtra club={club} torneo={torneo} extra={extra} onChange={v => { setExtra(v); setExtraCambiado(true); }} />
        )}

        {error && <div style={{ color:"#c0392b", fontSize:12, marginBottom:10 }}>{error}</div>}
        <div style={{ display:"flex", gap:8 }}>
          <button style={s.btn} onClick={guardar} disabled={loading}>
            {loading ? "Guardando..." : "Guardar"}
          </button>
          <button style={{ ...s.btn, background:"#8a9eaa" }} onClick={onClose}>Cancelar</button>
          <button style={{ ...s.btn, background:"white", color:"#c0392b", border:"1.5px solid #c0392b", marginLeft:"auto" }} onClick={eliminar} disabled={loading}>
            <Icono nombre="basura" texto />Eliminar club
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Clubes() {
  const isMobile = useIsMobile();
  const [menuAbierto, setMenuAbierto] = useState(null);
  const [clubes, setClubes] = useState([]);
  const [torneos, setTorneos] = useState([]);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [form, setForm] = useState({ nombre:"", usuario:"", password:"", torneoId:"" });
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [torneoFiltro, setTorneoFiltro] = useState("");
  const [modalUsuarios, setModalUsuarios] = useState(null);
  const [modalEditar, setModalEditar] = useState(null);

  useEffect(() => { cargarDatos(); }, []);

  async function cargarDatos() {
    const snapC = await getDocs(query(collection(db, "clubes_carnet"), orderBy("nombre")));
    setClubes(ordenarPorNombre(snapC.docs.map(d => ({ id:d.id, ...d.data() }))));
    const snapT = await getDocs(collection(db, "torneos_carnet"));
    setTorneos(snapT.docs.map(d => ({ id:d.id, ...d.data() })));
  }

  function handleLogoFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    setLogoFile(file);
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoPreview(URL.createObjectURL(file));
  }

  function cerrarForm() {
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setForm({ nombre:"", usuario:"", password:"", torneoId:"" });
    setLogoFile(null);
    setLogoPreview(null);
    setError("");
    setMostrarForm(false);
  }

  // Escape cierra la ventana de nuevo club
  useEffect(() => {
    if (!mostrarForm) return;
    const handler = e => { if (e.key === "Escape" && !loading) cerrarForm(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [mostrarForm, loading, logoPreview]);

  async function crearClub() {
    if (!form.nombre || !form.usuario || !form.password || !form.torneoId) { setError("Completá todos los campos"); return; }
    setLoading(true); setError("");
    try {
      const existe = await getDocs(query(collection(db, "Usuarios"), where("usuario", "==", form.usuario)));
      if (!existe.empty) { setError("El nombre de usuario ya está en uso. Elegí otro."); setLoading(false); return; }
      const clubesSnap = await getDocs(query(collection(db, "clubes_carnet"), where("torneoId", "==", form.torneoId)));
      const nombreNorm = form.nombre.trim().toLowerCase();
      if (clubesSnap.docs.some(d => d.data().nombre?.trim().toLowerCase() === nombreNorm)) {
        setError("Ya existe un club con ese nombre en este torneo."); setLoading(false); return;
      }
      const email = generarEmail(form.usuario);
      // Primero el logo: si falla, todavía no se creó la cuenta (y el usuario no queda tomado)
      let logoUrl = "";
      if (logoFile) {
        const { url } = await subirFotoADrive({
          archivo: logoFile,
          nombreArchivo: generarNombreLogo(form.nombre.trim()),
          torneoNombre: "Logos",
          clubNombre: "",
        });
        logoUrl = url;
      }
      let cred;
      try {
        cred = await crearCuenta(email, form.password);
      } catch (err) {
        // Si no se pudo crear la cuenta, el logo recién subido va a la papelera
        await eliminarArchivosDeDrive([logoUrl]);
        throw err;
      }
      await setDoc(doc(db, "Usuarios", cred.user.uid), { usuario:form.usuario, email, Rol:"club", rol:"club", Nombre:form.nombre, uid:cred.user.uid, clubId:cred.user.uid, activo:true });
      await addDoc(collection(db, "clubes_carnet"), { nombre:form.nombre, usuario:form.usuario, email, torneoId:form.torneoId, uid:cred.user.uid, permitirGaleria:false, creadoEn:new Date(), logoUrl });
      if (logoPreview) URL.revokeObjectURL(logoPreview);
      setForm({ nombre:"", usuario:"", password:"", torneoId:"" });
      setLogoFile(null);
      setLogoPreview(null);
      setMostrarForm(false);
      await cargarDatos();
    } catch(err) { setError("Error: " + err.message); }
    setLoading(false);
  }

  async function toggle(id, campo, actual) {
    await updateDoc(doc(db, "clubes_carnet", id), { [campo]: !actual });
    await cargarDatos();
  }

  function getNombreTorneo(id) {
    return torneos.find(t => t.id === id)?.nombre || "—";
  }

  function enviarWhatsapp(club) {
    const credencial = club.usuario || club.email;
    const msg = encodeURIComponent(`Hola *${club.nombre}*! 👋\n\nTe enviamos tus credenciales para *App-Carnet*:\n\n👤 Usuario: ${credencial}\n🔑 Contraseña: (la que te informamos)\n\n🔗 Ingresá en: ${window.location.origin}\n\n¡Cualquier consulta avisanos!`);
    window.open(`https://wa.me/?text=${msg}`, "_blank");
  }

  const clubesFiltrados = clubes.filter(c => {
    const coincideNombre = c.nombre.toLowerCase().includes(busqueda.toLowerCase());
    const coincideTorneo = torneoFiltro ? c.torneoId === torneoFiltro : true;
    return coincideNombre && coincideTorneo;
  });

  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.5rem" }}>
        <div style={s.titulo}><Icono nombre="escudo" tam={25} style={{ verticalAlign:"-4px", marginRight:8 }} />Clubes</div>
        <button style={s.btn} onClick={() => { setError(""); setMostrarForm(true); }}>+ Nuevo club</button>
      </div>

      {mostrarForm && (
        <div onMouseDown={e => { if (e.target === e.currentTarget && !loading) cerrarForm(); }}
          style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems: isMobile ? "flex-end" : "center", justifyContent:"center", zIndex:1000 }}>
        <div style={{ background:"white", borderRadius: isMobile ? "16px 16px 0 0" : 16, padding: isMobile ? "1.5rem 1.25rem" : "2rem", width:"100%", maxWidth:520, maxHeight:"90vh", overflowY:"auto", boxSizing:"border-box" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.25rem" }}>
            <div style={{ fontSize:16, fontWeight:600, color:"#1e3a4a" }}><Icono nombre="escudo" texto color="#a8842c" />Nuevo club</div>
            <button onClick={cerrarForm} disabled={loading} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:"#8a9eaa" }}>×</button>
          </div>
          <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap:12, marginBottom:12 }}>
            <div>
              <label style={s.label}>Nombre del club</label>
              <input style={s.input} value={form.nombre} onChange={e => setForm({...form, nombre:e.target.value})} placeholder="Club Atlético Norte" />
            </div>
            <div>
              <label style={s.label}>Usuario principal</label>
              <input type="text" style={s.input} value={form.usuario} onChange={e => setForm({...form, usuario:e.target.value})} placeholder="ej: atleticonorte2026" />
            </div>
            <div>
              <label style={s.label}>Contraseña</label>
              <CampoClave autoComplete="new-password" style={s.input} value={form.password} onChange={e => setForm({...form, password:e.target.value})} placeholder="Mínimo 6 caracteres" />
            </div>
            <div>
              <label style={s.label}>Torneo</label>
              <select style={s.input} value={form.torneoId} onChange={e => setForm({...form, torneoId:e.target.value})}>
                <option value="">— Seleccioná —</option>
                {torneos.filter(t => t.estado === "activo").map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
            </div>
          </div>

          <div style={{ marginBottom:12 }}>
            <label style={s.label}>Logo del club (opcional)</label>
            <div style={{ display:"flex", alignItems:"center", gap:12 }}>
              {logoPreview && (
                <img src={logoPreview} style={{ width:48, height:48, borderRadius:"50%", objectFit:"cover", border:"2px solid #ede5d5", flexShrink:0 }} />
              )}
              <input type="file" accept="image/*" onChange={handleLogoFile} style={{ fontSize:13 }} />
            </div>
          </div>

          {error && <div style={{ color:"#c0392b", fontSize:12, marginBottom:8 }}>{error}</div>}
          <div style={{ display:"flex", gap:8 }}>
            <button style={s.btn} onClick={crearClub} disabled={loading}>{loading ? "Creando..." : "Crear club"}</button>
            <button style={{ ...s.btn, background:"#8a9eaa" }} onClick={cerrarForm} disabled={loading}>Cancelar</button>
          </div>
        </div>
        </div>
      )}

      <div style={{ display:"flex", gap:12, marginBottom:"1rem" }}>
        <input style={{ ...s.inputSm, flex:1 }} placeholder="Buscar club..." value={busqueda} onChange={e => setBusqueda(e.target.value)} />
        <select style={s.inputSm} value={torneoFiltro} onChange={e => setTorneoFiltro(e.target.value)}>
          <option value="">Todos los torneos</option>
          {torneos.map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </select>
      </div>

      {isMobile ? (
        <div style={{ background:"white", borderRadius:12, border:"1px solid #ede5d5", overflow:"visible" }}>
          {clubesFiltrados.length === 0 && (
            <div style={{ textAlign:"center", color:"#8a9eaa", padding:"2rem", fontSize:13 }}>No se encontraron clubes.</div>
          )}
          {clubesFiltrados.map((c, i) => (
            <div
              key={c.id}
              style={{
                display:"flex", alignItems:"center", gap:10, padding:"10px 12px",
                borderBottom: i < clubesFiltrados.length - 1 ? "1px solid #f5f0e8" : "none",
              }}
            >
              {c.logoUrl ? (
                <img src={urlVisualizacion(c.logoUrl, 80)} style={{ width:32, height:32, borderRadius:"50%", objectFit:"cover", flexShrink:0 }} />
              ) : (
                <div style={{ width:32, height:32, borderRadius:"50%", background:"#f5f0e8", display:"flex", alignItems:"center", justifyContent:"center", fontSize:16, flexShrink:0 }}><Icono nombre="escudo" tam="1em" /></div>
              )}
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ display:"flex", alignItems:"center", gap:4 }}>
                  <span style={{ fontSize:13, fontWeight:600, color:"#1e3a4a", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{c.nombre}</span>
                  <button
                    onClick={() => setModalEditar(c)}
                    title="Editar nombre"
                    style={{ background:"none", border:"none", cursor:"pointer", fontSize:11, color:"#8a9eaa", padding:"2px", lineHeight:1, flexShrink:0 }}
                  ><Icono nombre="lapiz" tam="1.2em" color="currentColor" /></button>
                </div>
                <div style={{ fontSize:11, color:"#8a9eaa", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{getNombreTorneo(c.torneoId)}</div>
              </div>
              <MenuAcciones
                club={c}
                torneo={torneos.find(t => t.id === c.torneoId)}
                mostrarInscripcionEspecial={torneos.find(t => t.id === c.torneoId)?.estado !== "activo"}
                abierto={menuAbierto === c.id}
                onAbrir={() => setMenuAbierto(c.id)}
                onCerrar={() => setMenuAbierto(null)}
                onUsuarios={() => setModalUsuarios(c)}
                onWhatsapp={() => enviarWhatsapp(c)}
                onToggle={toggle}
              />
            </div>
          ))}
        </div>
      ) : (
        <div style={{ background:"white", borderRadius:12, border:"1px solid #ede5d5", overflow:"hidden" }}>
          <table style={{ width:"100%", borderCollapse:"collapse" }}>
            <thead style={{ background:"#f5f0e8" }}>
              <tr>
                <th style={s.th}>Club</th>
                <th style={s.th}>Torneo</th>
                <th style={{ ...s.th, textAlign:"center" }}>Insc. Especial</th>
                <th style={{ ...s.th, textAlign:"center" }}>Galería</th>
                <th style={{ ...s.th, textAlign:"center" }}>Carnets</th>
                <th style={{ ...s.th, textAlign:"center" }}>Usuarios</th>
                <th style={{ ...s.th, textAlign:"center" }}>WhatsApp</th>
              </tr>
            </thead>
            <tbody>
              {clubesFiltrados.length === 0 && (
                <tr><td colSpan={7} style={{ ...s.td, textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>No se encontraron clubes.</td></tr>
              )}
              {clubesFiltrados.map(c => (
                <tr key={c.id}>
                  <td style={{ ...s.td, fontWeight:600 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                      {c.logoUrl ? (
                        <img src={urlVisualizacion(c.logoUrl, 80)} style={{ width:32, height:32, borderRadius:"50%", objectFit:"cover", flexShrink:0 }} />
                      ) : (
                        <div style={{ width:32, height:32, borderRadius:"50%", background:"#f5f0e8", display:"flex", alignItems:"center", justifyContent:"center", fontSize:16, flexShrink:0 }}><Icono nombre="escudo" tam="1em" /></div>
                      )}
                      {c.nombre}
                      <button
                        onClick={() => setModalEditar(c)}
                        title="Editar nombre"
                        style={{ background:"none", border:"none", cursor:"pointer", fontSize:12, color:"#8a9eaa", padding:"2px 4px", lineHeight:1 }}
                      ><Icono nombre="lapiz" tam="1.2em" color="currentColor" /></button>
                    </div>
                  </td>
                  <td style={s.td}>{getNombreTorneo(c.torneoId)}</td>
                  <td style={{ ...s.td, textAlign:"center" }}>
                    {(() => {
                      const torneoEstado = torneos.find(t => t.id === c.torneoId)?.estado;
                      if (torneoEstado === "activo") return <span style={{ fontSize:11, color:"#8a9eaa" }}>—</span>;
                      return (
                        <div style={{ display:"flex", justifyContent:"center" }}>
                          <Switch value={c.inscripcionEspecial === true} onChange={() => toggle(c.id, "inscripcionEspecial", c.inscripcionEspecial === true)} />
                        </div>
                      );
                    })()}
                  </td>
                  <td style={{ ...s.td, textAlign:"center" }}>
                    <div style={{ display:"flex", justifyContent:"center" }}>
                      {torneos.find(t => t.id === c.torneoId)?.permitirGaleria === true
                        ? <PorTorneo texto="✓ Por torneo" />
                        : <Switch value={c.permitirGaleria} onChange={() => toggle(c.id, "permitirGaleria", c.permitirGaleria)} />}
                    </div>
                  </td>
                  <td style={{ ...s.td, textAlign:"center" }}>
                    <div style={{ display:"flex", justifyContent:"center" }}>
                      {torneos.find(t => t.id === c.torneoId)?.carnetsActivos === false
                        ? <PorTorneo texto="Apagados en torneo" />
                        : <Switch value={c.carnetsActivos !== false} onChange={() => toggle(c.id, "carnetsActivos", c.carnetsActivos !== false)} />}
                    </div>
                  </td>
                  <td style={{ ...s.td, textAlign:"center" }}>
                    <button style={s.btnSm("#1e3a4a")} onClick={() => setModalUsuarios(c)}><Icono nombre="persona" texto />Usuarios</button>
                  </td>
                  <td style={{ ...s.td, textAlign:"center" }}>
                    <button onClick={() => enviarWhatsapp(c)} style={{ background:"#25D366", color:"white", border:"none", borderRadius:8, padding:"6px 14px", fontSize:12, fontWeight:600, cursor:"pointer" }}>
                      <Icono nombre="whatsapp" texto />Enviar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalUsuarios && (
        <ModalUsuarios
          club={modalUsuarios}
          torneos={torneos}
          onClose={() => { setModalUsuarios(null); cargarDatos(); }}
        />
      )}

      {modalEditar && (
        <ModalEditarClub
          club={modalEditar}
          torneos={torneos}
          onClose={() => { setModalEditar(null); cargarDatos(); }}
        />
      )}
    </div>
  );
}
