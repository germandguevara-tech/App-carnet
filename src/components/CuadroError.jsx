import { createPortal } from "react-dom";
import Icono from "./Icono";

// Cuadro de error de los formularios de inscripción. Se cierra solo con "Entendido"
// (no tocando afuera), para que se lea. Si hay varios motivos, vienen en renglones separados.
function tituloDe(mensaje) {
  if (/^(Completá|Falta|Tenés que)/.test(mensaje)) return "Faltan datos";
  if (/^(Error|No se pud)/.test(mensaje)) return "Hubo un problema";
  return "No se puede inscribir";
}

// Sin conexión, el navegador da un mensaje en inglés distinto según el teléfono
function traducir(mensaje) {
  return /Failed to fetch|NetworkError|Load failed/i.test(mensaje)
    ? "No se pudo conectar. Revisá que tengas internet y probá de nuevo."
    : mensaje;
}

export default function CuadroError({ mensaje, onCerrar }) {
  if (!mensaje) return null;
  const texto = traducir(mensaje);
  const motivos = texto.split("\n").filter(Boolean);
  return createPortal(
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.55)", zIndex:1100, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div role="alertdialog" aria-modal="true" aria-label={tituloDe(texto)}
        style={{ background:"white", borderRadius:16, width:"100%", maxWidth:360, maxHeight:"85vh", overflowY:"auto", boxSizing:"border-box", padding:"22px 20px", textAlign:"center", borderTop:"6px solid #c0392b" }}>
        <div style={{ fontSize:38, lineHeight:1, color:"#c0392b" }}><Icono nombre="alerta" tam="1em" color="currentColor" /></div>
        <div style={{ fontSize:18, fontWeight:700, color:"#1e3a4a", margin:"10px 0 12px" }}>{tituloDe(texto)}</div>
        {motivos.map((m, i) => (
          <div key={i} style={{ fontSize:15, lineHeight:1.45, color:"#1a2e38", background:"#fdf0ee", borderRadius:10, padding:"10px 12px", marginBottom:8, overflowWrap:"anywhere" }}>{m}</div>
        ))}
        <button type="button" autoFocus onClick={onCerrar}
          style={{ marginTop:10, width:"100%", background:"#1e3a4a", color:"white", border:"none", borderRadius:12, padding:"14px", fontSize:16, fontWeight:600, cursor:"pointer", fontFamily:"inherit" }}>
          Entendido
        </button>
      </div>
    </div>,
    document.body
  );
}
