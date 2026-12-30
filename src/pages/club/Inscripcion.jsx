import { useState, useEffect } from "react";
import { db } from "../../firebase";
import { collection, addDoc, getDocs, query, where, updateDoc, doc, deleteField } from "firebase/firestore";
import { subirFotosJugador, limpiarFotosViejas, eliminarArchivosDeDrive } from "../../utils/drive";
import { normalizarTexto, normalizarDNI } from "../../utils/texto";
import ImageCropper from "../../components/ImageCropper";
import MarcoFoto from "../../components/MarcoFoto";
import CuadroError from "../../components/CuadroError";
import { leerDatosDNI } from "../../utils/dni";
import { verificarReglas, categoriasConCupoCompleto, usoIncorporaciones, mitadDeAnioActiva, jugadoresDelClub } from "../../utils/inscripcion";
import { firmaLiga } from "../../utils/permisosLiga";
import { ordenarCategorias, sugerirCategoria } from "../../utils/categorias";
import Icono from "../../components/Icono";

const estilos = {
  btn: { width:"100%", background:"#1e3a4a", color:"white", border:"none", borderRadius:12, padding:"14px", fontSize:15, fontWeight:600, cursor:"pointer" },
  btnGris: { width:"100%", background:"#8a9eaa", color:"white", border:"none", borderRadius:12, padding:"12px", fontSize:14, fontWeight:600, cursor:"pointer" },
  input: { width:"100%", padding:"12px 14px", border:"1.5px solid #ede5d5", borderRadius:10, fontSize:14, outline:"none", boxSizing:"border-box", background:"white", color:"#1a2e38", WebkitTextFillColor:"#1a2e38" },
  label: { fontSize:12, color:"#4a6070", fontWeight:600, textTransform:"uppercase", letterSpacing:"0.8px", display:"block", marginBottom:6 },
  stepDot: (activo, done) => ({ width:28, height:28, borderRadius:"50%", background: done ? "#c9a84c" : activo ? "#1e3a4a" : "#ede5d5", display:"flex", alignItems:"center", justifyContent:"center", fontSize:12, fontWeight:600, color: done||activo ? "white" : "#8a9eaa", flexShrink:0 }),
  stepLine: (done) => ({ flex:1, height:2, background: done ? "#c9a84c" : "#ede5d5" }),
};

export default function Inscripcion({ clubData, userData, liga = null, abierta, onVolver, jugadorAReinscribir }) {
  const [paso, setPaso] = useState(1);
  const [datos, setDatos] = useState({ apellido:"", nombre:"", dni:"", fechaNacimiento:"", categoria:"" });
  const [fotoFrente, setFotoFrente] = useState(null);   // dataURL string
  const [fotoDorso, setFotoDorso] = useState(null);     // dataURL string
  const [fotoCarnet, setFotoCarnet] = useState(null);   // dataURL string
  const [categorias, setCategorias] = useState([]);
  const [torneoConfig, setTorneoConfig] = useState(null);
  const [categoriasLlenas, setCategoriasLlenas] = useState([]);
  const [incorporaciones, setIncorporaciones] = useState([]); // uso por categoría, a mitad de año
  const [loading, setLoading] = useState(false);
  const [progreso, setProgreso] = useState("");
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState("");
  const [exito, setExito] = useState(false);
  const [cropperSrc, setCropperSrc] = useState(null);
  const [cropperTarget, setCropperTarget] = useState(null); // "frente" | "dorso" | "carnet"
  const [mostrarInstrucciones, setMostrarInstrucciones] = useState(() => !localStorage.getItem("instrucciones_vistas"));
  const [noMostrarDenuevo, setNoMostrarDenuevo] = useState(false);
  // Jugador rechazado que se está reinscribiendo. Es una copia local: al tocar "Inscribir otro"
  // se borra, para que el jugador siguiente no se guarde encima del reinscripto.
  const [reinscribiendo, setReinscribiendo] = useState(null);
  const [revisando, setRevisando] = useState(false);
  const [categoriaAuto, setCategoriaAuto] = useState(false);
  // Galería: la habilita el torneo para todos o el club en forma individual. Vale para las 3 fotos.
  const permitirGaleria = torneoConfig?.permitirGaleria === true || clubData?.permitirGaleria === true;

  function cerrarModalInstrucciones() {
    if (noMostrarDenuevo) localStorage.setItem("instrucciones_vistas", "1");
    setMostrarInstrucciones(false);
  }

  useEffect(() => { cargarCategorias(); }, [clubData]);
  useEffect(() => {
    if (jugadorAReinscribir) {
      setDatos({
        apellido: jugadorAReinscribir.apellido || "",
        nombre: jugadorAReinscribir.nombre || "",
        dni: jugadorAReinscribir.dni || "",
        fechaNacimiento: jugadorAReinscribir.fechaNacimiento || "",
        categoria: jugadorAReinscribir.categoria || ""
      });
      setReinscribiendo(jugadorAReinscribir);
      setPaso(1);
    }
  }, [jugadorAReinscribir]);

  async function cargarCategorias() {
    if (!clubData?.torneoId) return;
    const snapTorneo = await getDocs(query(collection(db, "torneos_carnet"), where("__name__", "==", clubData.torneoId)));
    if (!snapTorneo.empty) {
      const torneoData = snapTorneo.docs[0].data();
      clubData.torneoNombre = torneoData.nombre;
      setTorneoConfig(torneoData);
      const catItems = torneoData.categorias || [];
      if (catItems.length > 0) {
        const ids = catItems.map(c => typeof c === "string" ? c : c.id);
        const snapCats = await getDocs(collection(db, "categorias_carnet"));
        const todas = snapCats.docs.map(d => ({ id:d.id, ...d.data() }));
        const delTorneo = ordenarCategorias(todas.filter(c => ids.includes(c.id)));
        setCategorias(delTorneo);
        setCategoriasLlenas(await categoriasConCupoCompleto({ torneo: torneoData, torneoId: clubData.torneoId, clubId: userData.clubId, categorias: delTorneo }).catch(() => []));
        setIncorporaciones(mitadDeAnioActiva(torneoData)
          ? await jugadoresDelClub(userData.clubId, clubData.torneoId)
              .then(jugadores => usoIncorporaciones({ torneo: torneoData, categorias: delTorneo, clubId: userData.clubId, jugadores, excluirId: jugadorAReinscribir?.id }))
              .catch(() => [])
          : []);
      }
    }
  }

  async function irPaso2() {
    if (!fotoFrente || !fotoDorso) { setError("Tenés que subir las dos fotos del DNI"); return; }
    setError("");
    setProcesando(true);
    try {
      const resultado = await leerDatosDNI(fotoFrente, fotoDorso);
      if (resultado.apellido || resultado.nombre || resultado.dni) {
        const sugerida = sugerirCategoria(resultado.fechaNacimiento, torneoConfig, categorias);
        const usarSugerida = sugerida && !datos.categoria && !categoriasLlenas.includes(sugerida);
        if (usarSugerida) setCategoriaAuto(true);
        setDatos(prev => ({ ...prev, ...resultado, apellido: normalizarTexto(resultado.apellido), nombre: normalizarTexto(resultado.nombre), dni: normalizarDNI(resultado.dni), ...(usarSugerida ? { categoria: sugerida } : {}) }));
      }
    } catch(e) {
      // Si no se pudo leer el DNI, el club completa los datos a mano
    }
    setProcesando(false);
    setPaso(2);
  }

  // Revisa si el jugador se puede inscribir (otro club, pases, cupo y si ya está en este club).
  // Devuelve { error } o { snapExistente } para seguir.
  async function revisarJugador(dni) {
    const errores = await verificarReglas({ dni, torneo: torneoConfig, torneoId: clubData.torneoId, clubId: userData.clubId, categorias, categoriaNombre: datos.categoria, fechaNacimiento: datos.fechaNacimiento, excluirId: reinscribiendo?.id, paraElClub: !liga });
    if (errores.length > 0) return { error: errores.join("\n") };

    const snapExistente = await getDocs(query(
      collection(db, "jugadores_carnet"),
      where("dni", "==", dni),
      where("clubId", "==", userData.clubId),
      where("torneoId", "==", clubData.torneoId)
    ));
    const catNueva = categorias.find(c => c.nombre === datos.categoria);
    const tipoNuevo = catNueva?.tipo || "jugador";
    // Bloquear solo si la nueva inscripción es jugador y ya existe un jugador activo
    const conflicto = tipoNuevo === "jugador" && snapExistente.docs.some(d => {
      if (d.id === reinscribiendo?.id) return false;
      const j = d.data();
      if (["rechazado", "inactivo"].includes(j.estado)) return false;
      const catExistente = categorias.find(c => c.nombre === j.categoria);
      return (catExistente?.tipo || "jugador") === "jugador";
    });
    if (conflicto) return { error: "Este jugador ya está inscripto en este club" };
    return { snapExistente };
  }

  // Paso 2 → 3: se revisa antes de sacar la foto carnet, para no sacarla en vano
  async function irPaso3() {
    if (!datos.apellido || !datos.nombre || !datos.dni || !datos.fechaNacimiento || !datos.categoria) {
      setError("Completá todos los campos"); return;
    }
    setError(""); setRevisando(true);
    try {
      const r = await revisarJugador(normalizarDNI(datos.dni));
      if (r.error) { setError(r.error); return; }
      setPaso(3);
    } catch (e) {
      setError("No se pudo revisar el jugador: " + e.message);
    } finally {
      setRevisando(false);
    }
  }

  async function confirmarInscripcion() {
    if (!datos.apellido || !datos.nombre || !datos.dni || !datos.fechaNacimiento || !datos.categoria) {
      setError("Completá todos los campos"); return;
    }
    if (!fotoCarnet) { setError("Falta la foto carnet"); return; }
    setLoading(true); setError("");
    let urlsSubidas = [];
    let guardado = false;
    try {
      const apellido = normalizarTexto(datos.apellido);
      const nombre = normalizarTexto(datos.nombre);
      const dni = normalizarDNI(datos.dni);
      const torneoNombre = clubData?.torneoNombre || "Torneo";
      const clubNombre = clubData?.nombre || "Club";

      // Se vuelve a revisar justo antes de subir las fotos (otro club pudo inscribirlo mientras tanto)
      setProgreso("Verificando jugador...");
      const revision = await revisarJugador(dni);
      if (revision.error) {
        setError(revision.error);
        setLoading(false);
        return;
      }
      const { snapExistente } = revision;

      const { urls, nombresArchivos } = await subirFotosJugador({
        fotos: { carnet: fotoCarnet, dniFrente: fotoFrente, dniDorso: fotoDorso },
        apellido, nombre, dni, categoria: datos.categoria, torneoNombre, clubNombre,
        onProgreso: setProgreso,
      });
      urlsSubidas = Object.values(urls);

      setProgreso("Guardando inscripción...");

      const datosJugador = {
        apellido,
        nombre,
        dni,
        fechaNacimiento: datos.fechaNacimiento,
        categoria: datos.categoria,
        clubId: userData.clubId,
        torneoId: clubData.torneoId,
        estado: "pendiente",
        motivoRechazo: "",
        fotoCarnetUrl: urls.carnet,
        fotoDniFrente: urls.dniFrente,
        fotoDniDorso: urls.dniDorso,
        nombresArchivos,
        creadoEn: new Date(),
        // fichadoPorLiga: el club lo ve con un tilde en su lista de jugadores
        ...(liga ? { ...firmaLiga(userData.uid), fichadoPorLiga: true } : {}),
      };

      // Reinscripción: se actualiza el registro existente en lugar de crear otro.
      // Si viene del botón "Reinscribir" de un rechazado, se usa ese mismo registro
      // aunque haya cambiado la categoría, el nombre o el DNI.
      let viejo = null;
      if (reinscribiendo?.id && reinscribiendo.estado === "rechazado" && reinscribiendo.torneoId === clubData.torneoId) {
        viejo = reinscribiendo;
      } else {
        const docReinscribir = snapExistente.docs.find(d => {
          const j = d.data();
          return j.categoria === datos.categoria && ["rechazado", "inactivo"].includes(j.estado);
        });
        if (docReinscribir) viejo = { id: docReinscribir.id, ...docReinscribir.data() };
      }

      if (viejo) {
        // Las fotos nuevas quedan en la carpeta del torneo actual
        await updateDoc(doc(db, "jugadores_carnet", viejo.id), {
          ...datosJugador, carpetaDrive: deleteField(),
          ...(liga ? {} : { fichadoPorLiga: deleteField() }), // ahora lo presentó el club
        });
        guardado = true;
        await limpiarFotosViejas(viejo, [urls.carnet, urls.dniFrente, urls.dniDorso]);
      } else {
        await addDoc(collection(db, "jugadores_carnet"), datosJugador);
        guardado = true;
      }

      setExito(true);
    } catch(e) {
      // Si las fotos se subieron pero la inscripción no se guardó, se mandan a la papelera
      if (!guardado) await eliminarArchivosDeDrive(urlsSubidas);
      setError("Error al inscribir: " + e.message);
    }
    setLoading(false);
  }

  function abrirCropper(file, target) {
    setCropperSrc(URL.createObjectURL(file));
    setCropperTarget(target);
  }

  function handleCropSave(dataURL) {
    if (cropperTarget === "frente") setFotoFrente(dataURL);
    else if (cropperTarget === "dorso") setFotoDorso(dataURL);
    else if (cropperTarget === "carnet") setFotoCarnet(dataURL);
    URL.revokeObjectURL(cropperSrc);
    setCropperSrc(null);
    setCropperTarget(null);
  }

  function handleCropCancel() {
    URL.revokeObjectURL(cropperSrc);
    setCropperSrc(null);
    setCropperTarget(null);
  }

  function resetear() {
    cargarCategorias(); // se actualizan los cupos y las incorporaciones usadas
    setExito(false); setPaso(1); setReinscribiendo(null); setCategoriaAuto(false);
    setDatos({ apellido:"", nombre:"", dni:"", fechaNacimiento:"", categoria:"" });
    setFotoFrente(null); setFotoDorso(null); setFotoCarnet(null); setError("");
  }

  if (exito) return (
    <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:"1rem", padding:"2rem", textAlign:"center" }}>
      <div style={{ width:72, height:72, background:"#e8d5a0", borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:36 }}>✓</div>
      <div style={{ fontSize:20, fontWeight:600, color:"#1e3a4a" }}>¡Jugador inscripto{liga ? ` en ${clubData?.nombre}` : ""}!</div>
      <div style={{ fontSize:14, color:"#4a6070" }}>La inscripción fue enviada y está pendiente de revisión.</div>
      <button style={estilos.btn} onClick={resetear}>Inscribir otro</button>
      <button style={estilos.btnGris} onClick={onVolver}>Volver al inicio</button>
    </div>
  );

  if (clubData && !abierta) {
    return (
      <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:"1rem", padding:"2rem", textAlign:"center" }}>
        <div style={{ fontSize:48 }}><Icono nombre="candado" tam="1em" /></div>
        <div style={{ fontSize:18, fontWeight:600, color:"#1e3a4a" }}>Inscripción cerrada</div>
        <div style={{ fontSize:14, color:"#4a6070" }}>La inscripción no está habilitada en este momento.</div>
        <button style={{ background:"#8a9eaa", color:"white", border:"none", borderRadius:12, padding:"12px 24px", fontSize:14, fontWeight:600, cursor:"pointer" }} onClick={onVolver}>Volver</button>
      </div>
    );
  }

  return (
    <div>
      <CuadroError mensaje={error} onCerrar={() => setError("")} />
      {mostrarInstrucciones && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.7)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:2000, padding:"5vh 5vw", boxSizing:"border-box" }}>
          <div style={{ background:"#1a2f4a", borderRadius:16, width:"100%", height:"100%", display:"flex", flexDirection:"column", overflow:"hidden", position:"relative" }}>
            <button onClick={cerrarModalInstrucciones} style={{ position:"absolute", top:10, right:12, background:"none", border:"none", color:"rgba(255,255,255,0.7)", fontSize:28, cursor:"pointer", zIndex:1, lineHeight:1 }}>×</button>
            <div style={{ flex:1, overflowY:"auto" }}>
              <img src="/instrucciones-inscripcion.png" style={{ width:"100%", objectFit:"contain", display:"block" }} />
            </div>
            <div style={{ padding:"12px 16px 16px", background:"#1a2f4a" }}>
              <label style={{ display:"flex", alignItems:"center", gap:8, marginBottom:10, cursor:"pointer" }}>
                <input type="checkbox" checked={noMostrarDenuevo} onChange={e => setNoMostrarDenuevo(e.target.checked)} />
                <span style={{ color:"rgba(255,255,255,0.7)", fontSize:13 }}>No mostrar de nuevo</span>
              </label>
              <button onClick={cerrarModalInstrucciones} style={{ width:"100%", background:"#c9a84c", color:"#1e3a4a", border:"none", borderRadius:12, padding:"14px", fontSize:15, fontWeight:700, cursor:"pointer", letterSpacing:"0.5px" }}>EMPEZAR INSCRIPCIÓN</button>
            </div>
          </div>
        </div>
      )}
      <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:"1.25rem" }}>
        <button onClick={onVolver} style={{ background:"none", border:"none", fontSize:20, cursor:"pointer", color:"#1e3a4a" }}>←</button>
        <div style={{ fontSize:18, fontWeight:600, color:"#1e3a4a" }}>Inscribir jugador</div>
      </div>

      <div style={{ display:"flex", alignItems:"center", marginBottom:"1.5rem" }}>
        {[1,2,3].map((n, i) => (
          <div key={n} style={{ display:"flex", alignItems:"center", flex: i < 2 ? 1 : 0 }}>
            <div style={estilos.stepDot(paso===n, paso>n)}>{paso>n ? "✓" : n}</div>
            {i < 2 && <div style={estilos.stepLine(paso>n)} />}
          </div>
        ))}
      </div>

      {cropperSrc ? (
        <div style={{ display:"flex", flexDirection:"column", gap:"0.75rem" }}>
          <ImageCropper
            imageSrc={cropperSrc}
            mode={cropperTarget === "carnet" ? "carnet" : "dni"}
            onSave={handleCropSave}
            onCancel={handleCropCancel}
          />
          <button style={estilos.btnGris} onClick={handleCropCancel}>Cancelar</button>
        </div>
      ) : (
        <>
          {paso === 1 && (
            <div style={{ display:"flex", flexDirection:"column", gap:"1rem" }}>
              <div style={{ fontSize:14, fontWeight:600, color:"#1e3a4a" }}>Fotos del DNI</div>
              <div style={{ background:"#fff8e1", border:"1.5px solid #f0c040", borderRadius:10, padding:"10px 14px", fontSize:13, color:"#7a5c00" }}>
                <Icono nombre="info" texto />Subí las dos fotos del DNI para continuar. El sistema intentará leer los datos automáticamente.
              </div>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
                <div>
                  <label style={estilos.label}>Frente del DNI</label>
                  <MarcoFoto titulo="Frente del DNI" camara="environment" permitirGaleria={permitirGaleria} onArchivo={archivo => abrirCropper(archivo, "frente")}
                    style={{ display:"block", background: fotoFrente ? "#e8f5ee" : "white", border:`2px dashed ${fotoFrente ? "#1a6e4a" : "#ede5d5"}`, borderRadius:12, cursor:"pointer", overflow:"hidden" }}>
                    {fotoFrente ? (
                      <img src={fotoFrente} alt="DNI frente" style={{ width:"100%", aspectRatio:"85.6/54", objectFit:"cover", display:"block" }} />
                    ) : (
                      <div style={{ padding:"1.5rem 1rem", textAlign:"center" }}>
                        <div style={{ fontSize:28 }}><Icono nombre="carnet" tam="1em" /></div>
                        <div style={{ fontSize:12, color:"#8a9eaa", marginTop:4 }}>Tocar para subir</div>
                      </div>
                    )}
                  </MarcoFoto>
                </div>
                <div>
                  <label style={estilos.label}>Dorso del DNI</label>
                  <MarcoFoto titulo="Dorso del DNI" camara="environment" permitirGaleria={permitirGaleria} onArchivo={archivo => abrirCropper(archivo, "dorso")}
                    style={{ display:"block", background: fotoDorso ? "#e8f5ee" : "white", border:`2px dashed ${fotoDorso ? "#1a6e4a" : "#ede5d5"}`, borderRadius:12, cursor:"pointer", overflow:"hidden" }}>
                    {fotoDorso ? (
                      <img src={fotoDorso} alt="DNI dorso" style={{ width:"100%", aspectRatio:"85.6/54", objectFit:"cover", display:"block" }} />
                    ) : (
                      <div style={{ padding:"1.5rem 1rem", textAlign:"center" }}>
                        <div style={{ fontSize:28 }}><Icono nombre="codigo" tam="1em" /></div>
                        <div style={{ fontSize:12, color:"#8a9eaa", marginTop:4 }}>Tocar para subir</div>
                      </div>
                    )}
                  </MarcoFoto>
                </div>
              </div>
              <button style={{ ...estilos.btn, opacity: procesando ? 0.7 : 1 }} onClick={irPaso2} disabled={procesando}>
                {procesando ? "Leyendo datos..." : "Siguiente →"}
              </button>
            </div>
          )}

          {paso === 2 && (
            <div style={{ display:"flex", flexDirection:"column", gap:"1rem" }}>
              <div style={{ fontSize:14, fontWeight:600, color:"#1e3a4a" }}>Datos del jugador</div>
              <div>
                <label style={estilos.label}>Apellido/s</label>
                <input style={estilos.input} value={datos.apellido} onChange={e => setDatos({...datos, apellido:e.target.value})} placeholder="Apellido/s" />
              </div>
              <div>
                <label style={estilos.label}>Nombre/s</label>
                <input style={estilos.input} value={datos.nombre} onChange={e => setDatos({...datos, nombre:e.target.value})} placeholder="Nombre/s" />
              </div>
              <div>
                <label style={estilos.label}>DNI</label>
                <input style={estilos.input} value={datos.dni} onChange={e => setDatos({...datos, dni:e.target.value})} placeholder="Número de documento" />
              </div>
              <div>
                <label style={estilos.label}>Fecha de nacimiento</label>
                <input type="date" style={estilos.input} value={datos.fechaNacimiento} onChange={e => {
                  const fecha = e.target.value;
                  const sugerida = sugerirCategoria(fecha, torneoConfig, categorias);
                  // Solo se completa sola si el club no eligió una a mano
                  if ((!datos.categoria || categoriaAuto) && sugerida && !categoriasLlenas.includes(sugerida)) {
                    setDatos({ ...datos, fechaNacimiento: fecha, categoria: sugerida }); setCategoriaAuto(true);
                  } else setDatos({ ...datos, fechaNacimiento: fecha });
                }} />
              </div>
              <div>
                <label style={estilos.label}>Categoría</label>
                <select style={{ ...estilos.input, appearance:"none", color:"#1a2e38", WebkitTextFillColor:"#1a2e38" }} value={datos.categoria} onChange={e => { setDatos({...datos, categoria:e.target.value}); setCategoriaAuto(false); }}>
                  <option value="">— Seleccioná la categoría —</option>
                  {categorias.map(c => {
                    const llena = categoriasLlenas.includes(c.nombre);
                    const agotada = incorporaciones.some(i => i.nombre === c.nombre && i.usadas >= i.max);
                    return <option key={c.id} value={c.nombre} disabled={llena}>{c.nombre}{llena ? " (cupo completo)" : agotada ? " (sin incorporaciones)" : ""}</option>;
                  })}
                </select>
                {incorporaciones.filter(i => i.nombre === datos.categoria).map(i => (
                  <div key={i.id} style={{ fontSize:12, color: i.usadas >= i.max ? "#c0392b" : "#4a6070", marginTop:4 }}>
                    <Icono nombre="info" texto />{i.max === 0 ? "Esta categoría no permite incorporaciones a mitad de año." : `Incorporaciones de mitad de año: ${liga ? "el club usó" : "usaste"} ${i.usadas} de ${i.max}.`}
                  </div>
                ))}
                {categoriaAuto && datos.categoria && (
                  <div style={{ fontSize:12, color:"#1a6e4a", marginTop:4 }}>✓ Sugerida por la fecha de nacimiento. Podés cambiarla.</div>
                )}
              </div>
              <button style={{ ...estilos.btn, opacity: revisando ? 0.7 : 1 }} onClick={irPaso3} disabled={revisando}>{revisando ? "Revisando..." : "Siguiente →"}</button>
              <button style={estilos.btnGris} onClick={() => setPaso(1)}>← Volver</button>
            </div>
          )}

          {paso === 3 && (
            <div style={{ display:"flex", flexDirection:"column", gap:"1rem" }}>
              <div style={{ fontSize:14, fontWeight:600, color:"#1e3a4a" }}>Foto carnet</div>
              <div style={{ background:"#fff8e1", border:"1.5px solid #f0c040", borderRadius:10, padding:"10px 14px", fontSize:13, color:"#7a5c00" }}>
                <Icono nombre="camara" texto />Encuadrá el rostro — cara y hombros, fondo claro. Proporción 3×4.
              </div>
              <div style={{ display:"flex", justifyContent:"center" }}>
                <MarcoFoto titulo="Foto carnet" camara="user" permitirGaleria={permitirGaleria} onArchivo={archivo => abrirCropper(archivo, "carnet")}
                  style={{ display:"flex", background: fotoCarnet ? "#e8f5ee" : "#1a1a2e", border:`2px solid ${fotoCarnet ? "#1a6e4a" : "rgba(201,168,76,0.4)"}`, borderRadius:10, width:180, height:240, flexDirection:"column", alignItems:"center", justifyContent:"center", gap:10, cursor:"pointer", position:"relative", overflow:"hidden" }}>
                  {fotoCarnet ? (
                    <img src={fotoCarnet} alt="carnet" style={{ width:"100%", height:"100%", objectFit:"cover" }} />
                  ) : (
                    <>
                      <div style={{ width:100, height:133, border:"2.5px solid #c9a84c", borderRadius:4, opacity:0.8 }} />
                      <div style={{ color:"rgba(255,255,255,0.6)", fontSize:11, position:"absolute", bottom:10 }}>Tocá para sacar foto</div>
                      <div style={{ color:"rgba(255,255,255,0.4)", fontSize:10, position:"absolute", top:8, textTransform:"uppercase", letterSpacing:"0.8px" }}>3 × 4</div>
                    </>
                  )}
                </MarcoFoto>
              </div>
              <button style={{ ...estilos.btn, opacity: loading ? 0.7 : 1 }} onClick={confirmarInscripcion} disabled={loading}>
                {loading ? progreso || "Inscribiendo..." : liga ? `Confirmar inscripción en ${clubData?.nombre}` : "Confirmar inscripción"}
              </button>
              <button style={estilos.btnGris} onClick={() => setPaso(2)}>← Volver</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
