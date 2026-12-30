import { useState, useEffect } from "react";
import { db } from "../../firebase";
import { renombrarCarpetaEnDrive } from "../../utils/drive";
import { collection, addDoc, getDocs, doc, updateDoc, deleteDoc, orderBy, query, where, writeBatch, limit } from "firebase/firestore";
import Icono from "../../components/Icono";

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
  const conIncorporaciones = !!valores.fechaIncorporaciones;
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
        <div>
          <label style={s.label}>Carnets vencen el 31/12 de</label>
          <input style={s.input} inputMode="numeric" maxLength={4} value={valores.carnetVenceAnio||""}
            onChange={e => onChange(prev => ({ ...prev, carnetVenceAnio: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
            placeholder="Ej: 2028" />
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
        <Opcion
          checked={valores.controlarAnios === true}
          onChange={setBool("controlarAnios")}
          titulo="No permitir inscribir fuera de los años de la categoría"
          detalle="Usa los años Desde y Hasta de cada categoría, también en técnicos y delegados. Las que no tienen años no se controlan. Si no está tildado, se los puede inscribir y aparecen en naranja en Inscriptos." />
        <Opcion
          checked={valores.permitirGaleria === true}
          onChange={setBool("permitirGaleria")}
          titulo="Permitir subir fotos desde la galería"
          detalle="Vale para las 3 fotos (carnet y DNI), en todos los clubes y en los links públicos. Si no está tildado, solo con la cámara (salvo los clubes habilitados uno por uno)." />
        <Opcion
          checked={valores.carnetsActivos !== false}
          onChange={setBool("carnetsActivos")}
          titulo="Mostrar carnets digitales a los clubes"
          detalle="Si no está tildado, ningún club ve sus carnets. Desde Clubes se puede bloquear a un club puntual." />
      </div>

      <div style={{ border:"1.5px solid #ede5d5", borderRadius:8, padding:"12px 14px", marginBottom:16 }}>
        <div style={{ fontSize:13, fontWeight:600, color:"#1e3a4a" }}>Inscripción de mitad de año</div>
        <div style={{ fontSize:12, color:"#8a9eaa", margin:"2px 0 10px" }}>
          Los que se fichen desde esa fecha son incorporaciones, y cada club puede hacer hasta ese número por categoría. Las bajas no devuelven el lugar y el jugador que vuelve ocupa uno. Sin fecha, no se controla.
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14, alignItems:"end" }}>
          <div>
            <label style={s.label}>Cuentan desde</label>
            <input type="date" style={s.input} value={valores.fechaIncorporaciones||""} onChange={set("fechaIncorporaciones")} />
          </div>
          <div>
            <label style={s.label}>Incorporaciones por categoría</label>
            <input type="number" min="0" style={s.input} value={valores.maxIncorporaciones ?? ""} onChange={set("maxIncorporaciones")} placeholder="Ej: 3" />
          </div>
        </div>
      </div>

      <label style={{ ...s.label, marginBottom:2 }}>Categorías del torneo</label>
      <div style={{ fontSize:12, color:"#8a9eaa", marginBottom:8 }}>Desde y Hasta: años de nacimiento de cada categoría (vacío = no se controla). Máx.: cantidad máxima de jugadores por club en cada categoría (vacío = sin límite).{conIncorporaciones && " Incorp.: solo si esa categoría lleva un número distinto a mitad de año; en técnicos y delegados, vacío = sin límite."}</div>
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
        <div style={{ border:"1px solid #ede5d5", borderRadius:8, overflowX:"auto", marginBottom:20 }}>
          <table style={{ width:"100%", borderCollapse:"collapse" }}>
            <thead style={{ background:"#f5f0e8" }}>
              <tr>
                <th style={{ ...s.thCat, paddingLeft:12 }}>Categoría</th>
                <th style={s.thCat}>Desde</th>
                <th style={s.thCat}>Hasta</th>
                <th style={s.thCat} title="Cantidad máxima de jugadores por club en esta categoría. Vacío = sin límite.">Máx.</th>
                {conIncorporaciones && <th style={s.thCat} title="Incorporaciones de mitad de año en esta categoría. Vacío = el número general.">Incorp.</th>}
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
                    {conIncorporaciones && (
                      <td style={s.tdCat}>
                        <input type="number" min="0" style={{ ...s.inputSm, width: isMobile ? 50 : 64 }} value={cat.maxIncorporaciones ?? ""} onChange={e => cambiarCat(idx, "maxIncorporaciones", e.target.value)}
                          placeholder={esJugador && valores.maxIncorporaciones ? String(valores.maxIncorporaciones) : "∞"} title={esJugador ? "Vacío = el número general" : "Vacío = sin límite"} />
                      </td>
                    )}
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

// Sugiere nombre y temporada de la edición siguiente: "LIFFHUR 2026" → "LIFFHUR 2027"
function sugerirSiguiente(origen) {
  const nombre = (origen.nombre || "").trim();
  const anioNombre = nombre.match(/(19|20)\d{2}/)?.[0];
  const base = parseInt(origen.temporada) || parseInt(anioNombre) || new Date().getFullYear();
  const temporada = String(base + 1);
  const nuevoNombre = anioNombre ? nombre.replace(anioNombre, String(parseInt(anioNombre) + 1)) : `${nombre} ${temporada}`;
  return { nombre: nuevoNombre, temporada };
}

// Ventana "Nueva edición": crea el torneo del año siguiente copiando la configuración,
// pasa los clubes (y visualizadores y usuarios Liga), transfiere jugadores de las categorías elegidas
// y archiva la edición anterior.
function ModalNuevaEdicion({ origen, categorias, torneos, isMobile, onClose, onCreado }) {
  const [form, setForm] = useState(() => ({
    ...sugerirSiguiente(origen),
    fechaInicioInscripcion: "", fechaCierreInscripcion: "",
    // Los carnets nuevos de la edición siguiente vencen un año después que los de esta
    carnetVenceAnio: /^\d{4}$/.test(origen.carnetVenceAnio || "") ? String(parseInt(origen.carnetVenceAnio) + 1) : "",
    permitirVariosClubes: origen.permitirVariosClubes === true,
    noPermitirPases: origen.noPermitirPases === true,
    controlarAnios: origen.controlarAnios === true,
    // La fecha de mitad de año se carga de nuevo en cada edición; las cantidades se copian
    fechaIncorporaciones: "", maxIncorporaciones: origen.maxIncorporaciones ?? "",
    permitirGaleria: origen.permitirGaleria === true,
    carnetsActivos: origen.carnetsActivos !== false,
    categorias: (origen.categorias || []).map(c =>
      typeof c === "string" ? { id:c, anioNacDesde:"", anioNacHasta:"", permitePases:false } : { permitePases:false, ...c }
    ),
  }));
  const [datos, setDatos] = useState(null); // { clubes, jugadores, visualizadores }
  const [transferir, setTransferir] = useState([]); // ids de categorías a transferir
  const [pasarViz, setPasarViz] = useState(true);
  const [pasarLiga, setPasarLiga] = useState(true);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    (async () => {
      const [snapC, snapJ, snapV, snapL] = await Promise.all([
        getDocs(query(collection(db, "clubes_carnet"), where("torneoId", "==", origen.id))),
        getDocs(query(collection(db, "jugadores_carnet"), where("torneoId", "==", origen.id))),
        getDocs(query(collection(db, "Usuarios"), where("rol", "==", "visualizador"), where("torneoId", "==", origen.id))),
        getDocs(query(collection(db, "Usuarios"), where("rol", "==", "liga"), where("torneoIds", "array-contains", origen.id))),
      ]);
      setDatos({
        clubes: snapC.docs.map(d => ({ id:d.id, ...d.data() })),
        jugadores: snapJ.docs.map(d => ({ id:d.id, ...d.data() })),
        visualizadores: snapV.docs.map(d => ({ id:d.id, ...d.data() })),
        usuariosLiga: snapL.docs.map(d => ({ id:d.id, ...d.data() })),
      });
    })().catch(e => setError("No se pudieron cargar los datos: " + e.message));
  }, [origen.id]);

  const nombreCat = id => categorias.find(c => c.id === id)?.nombre || id;
  const clubesPorUid = Object.fromEntries((datos?.clubes || []).map(c => [c.uid, c]));
  // Solo se transfieren jugadores habilitados de clubes que pasan a la nueva edición
  const habilitados = (datos?.jugadores || []).filter(j => j.estado === "habilitado" && clubesPorUid[j.clubId]);
  const contar = id => habilitados.filter(j => j.categoria === nombreCat(id)).length;
  const catsConJugadores = form.categorias.filter(c => contar(c.id) > 0);
  const aTransferir = habilitados.filter(j => transferir.some(id => nombreCat(id) === j.categoria) && form.categorias.some(c => c.id && nombreCat(c.id) === j.categoria));
  const nombreRepetido = torneos.some(t => (t.nombre || "").trim().toLowerCase() === form.nombre.trim().toLowerCase());

  function toggleCat(id) {
    setTransferir(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  async function guardar() {
    if (!form.nombre.trim() || !form.fechaInicioInscripcion || !form.fechaCierreInscripcion) {
      setError("Completá el nombre y las fechas de inscripción."); return;
    }
    if (nombreRepetido) {
      setError("Ya existe un torneo con ese nombre. Usá otro (por ejemplo con el año) para que las fotos no se mezclen en Drive."); return;
    }
    const viz = pasarViz ? datos.visualizadores : [];
    const deLiga = pasarLiga ? datos.usuariosLiga : [];
    const resumen = [
      `Se va a crear "${form.nombre.trim()}".`,
      `Se pasan ${datos.clubes.length} club${datos.clubes.length === 1 ? "" : "es"} a la nueva edición.`,
      viz.length ? `Se pasan ${viz.length} visualizador${viz.length === 1 ? "" : "es"}.` : null,
      deLiga.length ? `Se pasan ${deLiga.length} usuario${deLiga.length === 1 ? "" : "s"} Liga.` : null,
      aTransferir.length ? `Se transfieren ${aTransferir.length} jugador${aTransferir.length === 1 ? "" : "es"} habilitado${aTransferir.length === 1 ? "" : "s"} de ${transferir.length} categoría${transferir.length === 1 ? "" : "s"}.` : "No se transfieren jugadores.",
      `"${origen.nombre}" queda archivado.`,
    ].filter(Boolean).join("\n");
    if (!confirm(`${resumen}\n\n¿Continuar?`)) return;

    setGuardando(true); setError("");
    try {
      const nuevoRef = await addDoc(collection(db, "torneos_carnet"), {
        ...form, nombre: form.nombre.trim(), estado:"activo", creadoEn:new Date(), edicionAnteriorId: origen.id,
      });
      const ops = [];
      datos.clubes.forEach(c => ops.push(b => b.update(doc(db, "clubes_carnet", c.id), { torneoId: nuevoRef.id })));
      viz.forEach(v => ops.push(b => b.update(doc(db, "Usuarios", v.id), { torneoId: nuevoRef.id })));
      deLiga.forEach(u => ops.push(b => b.update(doc(db, "Usuarios", u.id), { torneoIds: u.torneoIds.map(t => t === origen.id ? nuevoRef.id : t) })));
      aTransferir.forEach(j => {
        const { id, ...data } = j;
        ops.push(b => b.set(doc(collection(db, "jugadores_carnet")), {
          ...data,
          torneoId: nuevoRef.id,
          estado: "habilitado",
          motivoRechazo: "",
          creadoEn: new Date(),
          transferidoDe: id,
          // Sigue siendo el mismo carnet: mismo número (el QR impreso) y mismo vencimiento
          carnetId: data.carnetId || id,
          carnetVenceAnio: data.carnetVenceAnio || origen.carnetVenceAnio || "",
          // Las fotos siguen en la carpeta de Drive de la edición anterior
          carpetaDrive: data.carpetaDrive || { torneoNombre: (origen.nombre || "").trim(), clubNombre: (clubesPorUid[j.clubId]?.nombre || "").trim() },
        }));
      });
      ops.push(b => b.update(doc(db, "torneos_carnet", origen.id), { estado:"archivado" }));
      // Firestore acepta hasta 500 operaciones por lote
      for (let i = 0; i < ops.length; i += 400) {
        const batch = writeBatch(db);
        ops.slice(i, i + 400).forEach(op => op(batch));
        await batch.commit();
      }
      onCreado();
    } catch (e) {
      setError("Error al crear la nueva edición: " + e.message);
      setGuardando(false);
    }
  }

  const btnModal = { ...s.btn, flex:1, padding:"12px 18px", fontSize:14 };

  return (
    <Modal titulo={`Nueva edición de ${origen.nombre}`} onClose={guardando ? () => {} : onClose} isMobile={isMobile}>
      <FormTorneo
        valores={form} onChange={setForm} isMobile={isMobile} categoriasDisponibles={categorias}
        onQuitarCategoria={id => { setForm(prev => ({ ...prev, categorias: prev.categorias.filter(c => c.id !== id) })); setTransferir(prev => prev.filter(x => x !== id)); }}
      />
      {nombreRepetido && (
        <div style={{ fontSize:12, color:"#c0392b", marginTop:-8, marginBottom:16 }}><Icono nombre="alerta" texto />Ya existe un torneo con este nombre.</div>
      )}

      <label style={{ ...s.label, marginBottom:2 }}>Transferir jugadores de {origen.nombre}</label>
      <div style={{ fontSize:12, color:"#8a9eaa", marginBottom:8 }}>
        Tildá las categorías cuyos jugadores habilitados pasan a la nueva edición (mismo club, habilitados). El resto se inscribe de nuevo con el formulario.
      </div>
      {!datos ? (
        <div style={{ fontSize:12, color:"#8a9eaa", marginBottom:20 }}>Cargando jugadores...</div>
      ) : catsConJugadores.length === 0 ? (
        <div style={{ fontSize:12, color:"#8a9eaa", marginBottom:20 }}>No hay jugadores habilitados en las categorías de la nueva edición.</div>
      ) : (
        <div style={{ border:"1px solid #ede5d5", borderRadius:8, padding:"6px 12px", marginBottom:12 }}>
          <div style={{ display:"flex", justifyContent:"flex-end", gap:12, padding:"4px 0" }}>
            <button onClick={() => setTransferir(catsConJugadores.map(c => c.id))} style={{ background:"none", border:"none", color:"#1e3a4a", fontSize:12, fontWeight:600, cursor:"pointer", padding:0 }}>Tildar todas</button>
            <button onClick={() => setTransferir([])} style={{ background:"none", border:"none", color:"#8a9eaa", fontSize:12, fontWeight:600, cursor:"pointer", padding:0 }}>Ninguna</button>
          </div>
          <div style={{ display:"grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "1fr 1fr 1fr", gap:"4px 12px" }}>
            {catsConJugadores.map(c => (
              <label key={c.id} style={{ display:"flex", alignItems:"center", gap:8, fontSize:13, color:"#1e3a4a", padding:"5px 0", cursor:"pointer" }}>
                <input type="checkbox" style={{ width:16, height:16, cursor:"pointer" }} checked={transferir.includes(c.id)} onChange={() => toggleCat(c.id)} />
                <span><strong>{nombreCat(c.id)}</strong> <span style={{ color:"#8a9eaa" }}>({contar(c.id)})</span></span>
              </label>
            ))}
          </div>
        </div>
      )}

      {datos && (
        <div style={{ display:"flex", flexDirection:"column", gap:8, marginBottom:20 }}>
          <div style={{ fontSize:12, color:"#4a6070", background:"#f5f0e8", borderRadius:8, padding:"10px 12px" }}>
            <Icono nombre="escudo" texto />Pasan a la nueva edición <strong>{datos.clubes.length} club{datos.clubes.length === 1 ? "" : "es"}</strong>, con el mismo usuario y contraseña. <strong>{origen.nombre}</strong> queda archivado con todos sus jugadores.
          </div>
          {datos.visualizadores.length > 0 && (
            <Opcion checked={pasarViz} onChange={setPasarViz}
              titulo={`Pasar también los visualizadores (${datos.visualizadores.length})`}
              detalle="Si no se tilda, siguen viendo la edición anterior." />
          )}
          {datos.usuariosLiga.length > 0 && (
            <Opcion checked={pasarLiga} onChange={setPasarLiga}
              titulo={`Pasar también los usuarios Liga (${datos.usuariosLiga.length})`}
              detalle="Si no se tilda, tenés que elegirles el torneo nuevo desde Usuarios Liga." />
          )}
        </div>
      )}

      {error && <div style={{ fontSize:13, color:"#c0392b", background:"#fdecea", borderRadius:8, padding:"10px 12px", marginBottom:12 }}>{error}</div>}

      <div style={{ display:"flex", gap:10 }}>
        <button style={{ ...btnModal, opacity: !datos || guardando ? 0.6 : 1 }} onClick={guardar} disabled={!datos || guardando}>{guardando ? "Creando..." : "Crear nueva edición"}</button>
        <button style={{ ...btnModal, background:"#8a9eaa" }} onClick={onClose} disabled={guardando}>Cancelar</button>
      </div>
    </Modal>
  );
}

const FORM_VACIO = { nombre:"", fechaInicioInscripcion:"", fechaCierreInscripcion:"", temporada:"", carnetVenceAnio:"", permitirVariosClubes:false, noPermitirPases:false, controlarAnios:false, fechaIncorporaciones:"", maxIncorporaciones:"", permitirGaleria:false, carnetsActivos:true, categorias:[] };

export default function Torneos() {
  const [torneos, setTorneos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [form, setForm] = useState(FORM_VACIO);
  const [loading, setLoading] = useState(false);
  const [editando, setEditando] = useState(null);
  const [formEdit, setFormEdit] = useState({});
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const [verArchivados, setVerArchivados] = useState(false);
  const [nuevaEdicionDe, setNuevaEdicionDe] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState("");

  useEffect(() => { cargarDatos(); }, []);

  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

  // Mientras carga se muestra "Cargando..." (antes aparecía "No hay torneos creados todavía").
  // Si la consulta falla (por ejemplo, justo después de iniciar sesión), se reintenta una vez
  // y, si vuelve a fallar, se muestra el error con un botón para reintentar.
  async function cargarDatos(reintento = true) {
    setErrorCarga("");
    try {
      const [snap, snapCat] = await Promise.all([
        getDocs(query(collection(db, "torneos_carnet"), orderBy("creadoEn", "desc"))),
        getDocs(query(collection(db, "categorias_carnet"), orderBy("nombre"))),
      ]);
      setTorneos(snap.docs.map(d => ({ id:d.id, ...d.data() })));
      setCategorias(snapCat.docs.map(d => ({ id:d.id, ...d.data() })));
      setCargando(false);
    } catch (err) {
      if (reintento) {
        await new Promise(r => setTimeout(r, 1500));
        return cargarDatos(false);
      }
      setErrorCarga(err.message);
      setCargando(false);
    }
  }

  function quitarCategoriaCrear(id) {
    setForm(prev => ({ ...prev, categorias: prev.categorias.filter(c => c.id !== id) }));
  }

  async function quitarCategoriaEdit(id) {
    // Los jugadores guardan el nombre de su categoría (no el id)
    const nombreCat = categorias.find(c => c.id === id)?.nombre;
    const snap = nombreCat
      ? await getDocs(query(collection(db, "jugadores_carnet"), where("torneoId", "==", editando), where("categoria", "==", nombreCat)))
      : { docs: [] };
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

  async function archivar(t) {
    if (!confirm(`¿Archivar "${t.nombre}"?\n\nDeja de aparecer en la lista de torneos. Lo podés ver y desarchivar desde "Ver archivados".`)) return;
    await cambiarEstado(t.id, "archivado");
  }

  function iniciarEdicion(t) {
    const cats = (t.categorias || []).map(c =>
      typeof c === "string" ? { id:c, anioNacDesde:"", anioNacHasta:"", permitePases:false } : { permitePases:false, ...c }
    );
    setFormEdit({
      nombre:t.nombre, temporada:t.temporada||"", carnetVenceAnio:t.carnetVenceAnio||"",
      fechaInicioInscripcion:t.fechaInicioInscripcion, fechaCierreInscripcion:t.fechaCierreInscripcion,
      permitirVariosClubes:t.permitirVariosClubes === true, noPermitirPases:t.noPermitirPases === true, controlarAnios:t.controlarAnios === true,
      fechaIncorporaciones:t.fechaIncorporaciones||"", maxIncorporaciones:t.maxIncorporaciones ?? "",
      permitirGaleria:t.permitirGaleria === true, carnetsActivos:t.carnetsActivos !== false,
      categorias:cats,
    });
    setEditando(t.id);
  }

  async function guardarEdicion(id) {
    const nombreNuevo = (formEdit.nombre || "").trim();
    const nombreViejo = (torneos.find(t => t.id === id)?.nombre || "").trim();
    if (!nombreNuevo) { alert("El nombre no puede estar vacío."); return; }
    const avisos = [];
    if (nombreNuevo !== nombreViejo) {
      if (torneos.some(t => t.id !== id && (t.nombre || "").trim().toLowerCase() === nombreNuevo.toLowerCase())) {
        alert(`Ya existe un torneo llamado "${nombreNuevo}".`);
        return;
      }
      // Se renombra la carpeta del torneo en Drive y los jugadores transferidos que la tienen guardada
      const res = await renombrarCarpetaEnDrive({ nombreActual: nombreViejo, nombreNuevo });
      if (res?.ok) {
        const snapJ = await getDocs(query(collection(db, "jugadores_carnet"), where("carpetaDrive.torneoNombre", "==", nombreViejo)));
        await Promise.all(snapJ.docs.map(d => updateDoc(d.ref, { "carpetaDrive.torneoNombre": nombreNuevo })));
      } else {
        avisos.push(res?.error || "error desconocido");
      }
    }
    await updateDoc(doc(db, "torneos_carnet", id), {
      nombre: nombreNuevo,
      temporada: formEdit.temporada,
      carnetVenceAnio: formEdit.carnetVenceAnio || "",
      fechaInicioInscripcion: formEdit.fechaInicioInscripcion,
      fechaCierreInscripcion: formEdit.fechaCierreInscripcion,
      permitirVariosClubes: formEdit.permitirVariosClubes === true,
      noPermitirPases: formEdit.noPermitirPases === true,
      controlarAnios: formEdit.controlarAnios === true,
      fechaIncorporaciones: formEdit.fechaIncorporaciones || "",
      maxIncorporaciones: formEdit.maxIncorporaciones ?? "",
      permitirGaleria: formEdit.permitirGaleria === true,
      carnetsActivos: formEdit.carnetsActivos !== false,
      categorias: formEdit.categorias || []
    });
    setEditando(null);
    await cargarDatos();
    if (avisos.length > 0) {
      alert(`⚠️ El torneo se guardó, pero no se pudo renombrar su carpeta en Drive:\n\n• ${avisos.join("\n• ")}\n\nRevisá en Drive y renombrá a mano la carpeta "${nombreViejo}" → "${nombreNuevo}".`);
    }
  }

  async function eliminarTorneo(id) {
    const snap = await getDocs(query(collection(db, "clubes_carnet"), where("torneoId", "==", id)));
    if (snap.size > 0) {
      alert("No podés eliminar este torneo porque tiene clubes asociados.");
      return;
    }
    const snapJ = await getDocs(query(collection(db, "jugadores_carnet"), where("torneoId", "==", id), limit(1)));
    if (!snapJ.empty) {
      alert("No podés eliminar este torneo porque tiene jugadores inscriptos. Si ya terminó, archivalo.");
      return;
    }
    if (!confirm("¿Eliminar este torneo?")) return;
    await deleteDoc(doc(db, "torneos_carnet", id));
    await cargarDatos();
  }

  const btnModal = { ...s.btn, flex:1, padding:"12px 18px", fontSize:14 };
  const cantArchivados = torneos.filter(t => t.estado === "archivado").length;
  const torneosVisibles = torneos.filter(t => verArchivados ? t.estado === "archivado" : t.estado !== "archivado");
  const btnLink = { background:"none", border:"none", color:"#4a6070", fontSize:13, fontWeight:600, cursor:"pointer", padding:"6px 4px" };

  // Botones de acción de cada torneo (compartidos entre tabla y tarjetas)
  function Acciones({ t, grande }) {
    const pad = grande ? { padding:"8px 14px", fontSize:12 } : {};
    if (t.estado === "archivado") {
      return (
        <>
          <button style={{ ...s.btnSm("#1e3a4a"), ...pad }} onClick={() => cambiarEstado(t.id, "cerrado")}>Desarchivar</button>
          <button style={{ background:"none", border:"1.5px solid #c0392b", borderRadius:6, padding: grande ? "8px 12px" : "4px 8px", cursor:"pointer", fontSize:14, color:"#c0392b" }} onClick={() => eliminarTorneo(t.id)}>✕</button>
        </>
      );
    }
    return (
      <>
        {grande
          ? <button style={{ ...s.btn, fontSize:13, padding:"8px 16px" }} onClick={() => iniciarEdicion(t)}><Icono nombre="lapiz" texto />Editar</button>
          : <button style={{ background:"none", border:"1.5px solid #c9a84c", borderRadius:6, padding:"4px 8px", cursor:"pointer", fontSize:14, color:"#c9a84c" }} onClick={() => iniciarEdicion(t)}><Icono nombre="lapiz" tam="1.2em" color="currentColor" /></button>}
        <button style={{ ...s.btnSm("#c9a84c"), ...pad }} onClick={() => setNuevaEdicionDe(t)} title="Crear la edición del año siguiente">Nueva edición</button>
        {t.estado === "activo" && <button style={{ ...s.btnSm("#c0392b"), ...pad }} onClick={() => cambiarEstado(t.id, "cerrado")}>Cerrar</button>}
        {t.estado === "cerrado" && <button style={{ ...s.btnSm("#1a6e4a"), ...pad }} onClick={() => cambiarEstado(t.id, "activo")}>Reabrir</button>}
        <button style={{ ...s.btnSm("#8a9eaa"), ...pad }} onClick={() => archivar(t)}>Archivar</button>
        <button style={{ background:"none", border:"1.5px solid #c0392b", borderRadius:6, padding: grande ? "8px 12px" : "4px 8px", cursor:"pointer", fontSize:14, color:"#c0392b" }} onClick={() => eliminarTorneo(t.id)}>✕</button>
      </>
    );
  }

  const mensajeVacio = cargando
    ? "Cargando torneos..."
    : errorCarga
      ? <span style={{ color:"#c0392b" }}>No se pudieron cargar los torneos ({errorCarga}). <button onClick={() => { setCargando(true); cargarDatos(); }} style={{ background:"none", border:"none", color:"#1e3a4a", fontWeight:600, textDecoration:"underline", cursor:"pointer", fontSize:"inherit" }}>Reintentar</button></span>
      : verArchivados ? "No hay torneos archivados." : "No hay torneos creados todavía.";
  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.5rem", gap:8, flexWrap:"wrap" }}>
        <div style={s.titulo}><Icono nombre={verArchivados ? "archivo" : "trofeo"} tam={25} style={{ verticalAlign:"-4px", marginRight:8 }} />{verArchivados ? "Torneos archivados" : "Torneos"}</div>
        <div style={{ display:"flex", alignItems:"center", gap:8 }}>
          {verArchivados
            ? <button style={btnLink} onClick={() => setVerArchivados(false)}>← Volver a torneos</button>
            : <>
                {cantArchivados > 0 && <button style={btnLink} onClick={() => setVerArchivados(true)}>Ver archivados ({cantArchivados})</button>}
                <button style={s.btn} onClick={() => setMostrarForm(true)}>+ Nuevo torneo</button>
              </>}
        </div>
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
              {torneosVisibles.length === 0 && (
                <tr><td colSpan={5} style={{ ...s.td, textAlign:"center", color:"#8a9eaa", padding:"2rem" }}>{mensajeVacio}</td></tr>
              )}
              {torneosVisibles.map(t => (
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
                      {Acciones({ t, grande:false })}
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
          {torneosVisibles.length === 0 && (
            <div style={{ ...s.card, textAlign:"center", color:"#8a9eaa" }}>{mensajeVacio}</div>
          )}
          {torneosVisibles.map(t => (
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
                {Acciones({ t, grande:true })}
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

      {/* Ventana: nueva edición */}
      {nuevaEdicionDe && (
        <ModalNuevaEdicion
          origen={nuevaEdicionDe}
          categorias={categorias}
          torneos={torneos}
          isMobile={isMobile}
          onClose={() => setNuevaEdicionDe(null)}
          onCreado={async () => { setNuevaEdicionDe(null); await cargarDatos(); }}
        />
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
