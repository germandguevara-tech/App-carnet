import { useState, useEffect } from "react";
import { db } from "../../firebase";
import { collection, getDocs, query, where, limit } from "firebase/firestore";
import { carpetaDriveDe, nombresArchivosGuardados } from "../../utils/drive";
import { cargarConfigGeneral, guardarConfigGeneral, limpiarRutaBase, MOTIVOS_RECHAZO_DEFAULT } from "../../utils/config";
import Icono from "../../components/Icono";

const s = {
  titulo: { fontSize:22, fontWeight:600, color:"#1e3a4a", margin:0 },
  card: { background:"white", borderRadius:12, padding:"1.5rem", border:"1px solid #ede5d5", marginBottom:"1rem" },
  input: { width:"100%", padding:"10px 12px", border:"1.5px solid #ede5d5", borderRadius:8, fontSize:14, outline:"none", boxSizing:"border-box" },
  label: { fontSize:12, color:"#4a6070", fontWeight:600, textTransform:"uppercase", letterSpacing:"0.8px", display:"block", marginBottom:6 },
  btn: { background:"#1e3a4a", color:"white", border:"none", borderRadius:8, padding:"10px 20px", fontSize:14, fontWeight:600, cursor:"pointer" },
  code: { background:"#f5f0e8", padding:"2px 6px", borderRadius:4, fontSize:12, wordBreak:"break-all" },
};

// Botón de guardar con su estado ("Guardando...", "✓ Guardado") y el error si falla
function useGuardado() {
  const [estado, setEstado] = useState(""); // "" | "guardando" | "ok"
  const [error, setError] = useState("");
  async function ejecutar(fn) {
    setEstado("guardando"); setError("");
    try {
      await fn();
      setEstado("ok");
      setTimeout(() => setEstado(""), 2000);
    } catch (err) {
      setEstado("");
      setError("No se pudo guardar: " + err.message);
    }
  }
  return { estado, error, ejecutar };
}

function BotonGuardar({ guardado, onClick, deshabilitado }) {
  return (
    <>
      {guardado.error && <div style={{ color:"#c0392b", fontSize:12, marginBottom:8 }}>{guardado.error}</div>}
      <button style={{ ...s.btn, opacity: deshabilitado ? 0.6 : 1 }} onClick={onClick} disabled={guardado.estado === "guardando" || deshabilitado}>
        {guardado.estado === "ok" ? "✓ Guardado" : guardado.estado === "guardando" ? "Guardando..." : "Guardar"}
      </button>
    </>
  );
}

export default function Configuracion() {
  const [rutaBase, setRutaBase] = useState("");
  const [motivos, setMotivos] = useState([]);
  const [nuevoMotivo, setNuevoMotivo] = useState("");
  const [ejemplo, setEjemplo] = useState(null); // { torneoNombre, clubNombre, archivo }
  const guardadoRuta = useGuardado();
  const guardadoMotivos = useGuardado();

  useEffect(() => { cargar(); }, []);

  async function cargar() {
    const config = await cargarConfigGeneral();
    setRutaBase(config.rutaBase);
    setMotivos(config.motivosRechazo);

    // Ejemplo real: un jugador del torneo activo (o de cualquiera), con su carpeta y su archivo
    const [snapT, snapC] = await Promise.all([getDocs(collection(db, "torneos_carnet")), getDocs(collection(db, "clubes_carnet"))]);
    const torneos = snapT.docs.map(d => ({ id:d.id, ...d.data() }));
    const clubes = snapC.docs.map(d => ({ id:d.id, ...d.data() }));
    // Se prueba con cada torneo activo y, si ninguno tiene jugadores, con cualquiera
    let snapJ = { empty: true };
    for (const t of torneos.filter(t => t.estado === "activo")) {
      snapJ = await getDocs(query(collection(db, "jugadores_carnet"), where("torneoId", "==", t.id), limit(1)));
      if (!snapJ.empty) break;
    }
    if (snapJ.empty) snapJ = await getDocs(query(collection(db, "jugadores_carnet"), limit(1)));
    if (!snapJ.empty) {
      const j = snapJ.docs[0].data();
      const carpeta = carpetaDriveDe(j, torneos, clubes);
      setEjemplo({ ...carpeta, archivo: nombresArchivosGuardados(j).carnet });
    }
  }

  function guardarRuta() {
    const limpia = limpiarRutaBase(rutaBase);
    setRutaBase(limpia);
    guardadoRuta.ejecutar(() => guardarConfigGeneral({ rutaBase: limpia }));
  }

  function agregarMotivo() {
    const m = nuevoMotivo.trim();
    if (!m || motivos.some(x => x.toLowerCase() === m.toLowerCase())) return;
    setMotivos(prev => [...prev, m]);
    setNuevoMotivo("");
  }

  function mover(i, delta) {
    setMotivos(prev => {
      const lista = [...prev];
      const j = i + delta;
      if (j < 0 || j >= lista.length) return prev;
      [lista[i], lista[j]] = [lista[j], lista[i]];
      return lista;
    });
  }

  function guardarMotivos() {
    const lista = motivos.map(m => m.trim()).filter(Boolean);
    setMotivos(lista);
    guardadoMotivos.ejecutar(() => guardarConfigGeneral({ motivosRechazo: lista }));
  }

  const rutaEjemplo = limpiarRutaBase(rutaBase) || "C:\\Users\\Usuario\\Documents\\App-Carnet";
  const ejemploTexto = ejemplo
    ? `${rutaEjemplo}\\${ejemplo.torneoNombre}\\${ejemplo.clubNombre}\\${ejemplo.archivo}`
    : `${rutaEjemplo}\\TORNEO\\CLUB\\CATEGORIA-APELLIDO NOMBRE-DNI.jpg`;

  return (
    <div>
      <div style={{ marginBottom:"1.5rem" }}>
        <div style={s.titulo}><Icono nombre="engranaje" tam={25} style={{ verticalAlign:"-4px", marginRight:8 }} />Configuración</div>
      </div>

      <div style={s.card}>
        <div style={{ fontSize:15, fontWeight:600, color:"#1e3a4a", marginBottom:"1rem" }}>Ruta base para fotos (CorelDraw)</div>
        <div style={{ fontSize:13, color:"#4a6070", marginBottom:"1rem", lineHeight:1.6 }}>
          Es la carpeta de esta compu donde están las fotos de Google Drive (la carpeta <b>App-Carnet</b>). Se usa para armar las rutas del Excel para la fusión de CorelDraw.
        </div>
        <div style={{ background:"#e8f0fe", border:"1px solid #b8cdf5", borderRadius:8, padding:"10px 14px", fontSize:13, color:"#1e3a4a", marginBottom:"1rem", lineHeight:1.6 }}>
          <Icono nombre="idea" texto /><b>Recomendado:</b> instalá <b>Google Drive para escritorio</b>. Drive aparece como una unidad de la compu y las fotos están siempre al día, sin bajarlas a mano. En ese caso la ruta es algo como{" "}
          <code style={s.code}>G:\Mi unidad\App-Carnet</code> (la letra puede cambiar).
          <br />Si las bajás a mano, poné la carpeta donde las guardás, por ejemplo <code style={s.code}>C:\Users\Usuario\Documents\App-Carnet</code>.
        </div>
        <div style={{ marginBottom:"1rem" }}>
          <label style={s.label}>Ruta base</label>
          <input
            style={s.input}
            value={rutaBase}
            onChange={e => setRutaBase(e.target.value)}
            onBlur={() => setRutaBase(r => limpiarRutaBase(r))}
            placeholder="G:\Mi unidad\App-Carnet"
          />
        </div>
        <div style={{ fontSize:12, color:"#8a9eaa", marginBottom:"1rem", lineHeight:1.6 }}>
          {ejemplo ? "Así va a quedar en el Excel la foto carnet de un jugador real:" : "El Excel va a generar rutas como:"}<br />
          <code style={s.code}>{ejemploTexto}</code>
        </div>
        <BotonGuardar guardado={guardadoRuta} onClick={guardarRuta} />
      </div>

      <div style={s.card}>
        <div style={{ fontSize:15, fontWeight:600, color:"#1e3a4a", marginBottom:"0.5rem" }}>Motivos de rechazo</div>
        <div style={{ fontSize:13, color:"#4a6070", marginBottom:"1rem", lineHeight:1.6 }}>
          Son las opciones que aparecen en Inscriptos al rechazar a un jugador. El club ve el motivo elegido.
        </div>
        <div style={{ display:"flex", flexDirection:"column", gap:6, marginBottom:"0.75rem" }}>
          {motivos.map((m, i) => (
            <div key={i} style={{ display:"flex", gap:6, alignItems:"center" }}>
              <input style={{ ...s.input, padding:"8px 10px", fontSize:13 }} value={m}
                onChange={e => setMotivos(prev => prev.map((x, k) => k === i ? e.target.value : x))} />
              <button title="Subir" onClick={() => mover(i, -1)} disabled={i === 0}
                style={{ background:"#f5f0e8", border:"none", borderRadius:6, width:30, height:32, cursor:"pointer", opacity: i === 0 ? 0.4 : 1 }}>↑</button>
              <button title="Bajar" onClick={() => mover(i, 1)} disabled={i === motivos.length - 1}
                style={{ background:"#f5f0e8", border:"none", borderRadius:6, width:30, height:32, cursor:"pointer", opacity: i === motivos.length - 1 ? 0.4 : 1 }}>↓</button>
              <button title="Quitar" onClick={() => setMotivos(prev => prev.filter((_, k) => k !== i))}
                style={{ background:"#fdecea", color:"#c0392b", border:"none", borderRadius:6, width:30, height:32, cursor:"pointer", fontWeight:700 }}>×</button>
            </div>
          ))}
        </div>
        <div style={{ display:"flex", gap:6, marginBottom:"1rem" }}>
          <input style={{ ...s.input, padding:"8px 10px", fontSize:13 }} value={nuevoMotivo} placeholder="Nuevo motivo..."
            onChange={e => setNuevoMotivo(e.target.value)} onKeyDown={e => { if (e.key === "Enter") agregarMotivo(); }} />
          <button style={{ ...s.btn, padding:"8px 14px", fontSize:13, whiteSpace:"nowrap" }} onClick={agregarMotivo}>+ Agregar</button>
        </div>
        <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
          <BotonGuardar guardado={guardadoMotivos} onClick={guardarMotivos} deshabilitado={motivos.filter(m => m.trim()).length === 0} />
          <button onClick={() => { if (confirm("¿Volver a la lista de motivos original? (Hay que guardar después)")) setMotivos(MOTIVOS_RECHAZO_DEFAULT); }}
            style={{ background:"none", border:"none", color:"#8a9eaa", fontSize:12, textDecoration:"underline", cursor:"pointer" }}>
            Restaurar los originales
          </button>
        </div>
      </div>
    </div>
  );
}
