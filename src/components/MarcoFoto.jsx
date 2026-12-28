import { useState } from "react";
import { createPortal } from "react-dom";
import Icono from "./Icono";

// Recuadro que se toca para cargar una foto en los formularios de inscripción.
// - Sin galería permitida: abre directo la cámara.
// - Con galería permitida: abre un menú para sacar la foto o elegirla de la galería.
//   El menú es propio porque, sin "capture", muchos Android abren directo la galería
//   y no dejan usar la cámara.
// camara: "environment" (trasera, para el DNI) o "user" (frontal, para la foto carnet)
const estiloOpcion = {
  display:"block", width:"100%", boxSizing:"border-box", background:"white", border:"1.5px solid #ede5d5", color:"#1e3a4a",
  borderRadius:12, padding:"15px 12px", fontSize:16, fontWeight:600, textAlign:"center", cursor:"pointer", fontFamily:"inherit",
};

export default function MarcoFoto({ titulo, camara, permitirGaleria, onArchivo, style, children }) {
  const [abierto, setAbierto] = useState(false);

  function elegir(e) {
    const archivo = e.target.files[0];
    e.target.value = "";
    if (!archivo) return;
    setAbierto(false);
    onArchivo(archivo);
  }

  if (!permitirGaleria) return (
    <label style={style}>
      {children}
      <input type="file" accept="image/*" capture={camara} onChange={elegir} style={{ display:"none" }} />
    </label>
  );

  return (
    <>
      <div role="button" tabIndex={0} aria-label={titulo} style={style} onClick={() => setAbierto(true)}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAbierto(true); } }}>
        {children}
      </div>
      {abierto && createPortal(
        <div onClick={() => setAbierto(false)} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", zIndex:1000, display:"flex", alignItems:"flex-end", justifyContent:"center" }}>
          <div role="dialog" aria-label={titulo} onClick={e => e.stopPropagation()}
            style={{ background:"#f5f0e8", borderRadius:"18px 18px 0 0", width:"100%", maxWidth:480, boxSizing:"border-box", padding:"18px 16px calc(18px + env(safe-area-inset-bottom))", display:"flex", flexDirection:"column", gap:10 }}>
            <div style={{ textAlign:"center", fontSize:14, fontWeight:600, color:"#4a6070", marginBottom:2 }}>{titulo}</div>
            <label style={estiloOpcion}>
              <Icono nombre="camara" texto color="#a8842c" />Sacar foto
              <input type="file" accept="image/*" capture={camara} onChange={elegir} style={{ display:"none" }} />
            </label>
            <label style={estiloOpcion}>
              <Icono nombre="imagen" texto color="#a8842c" />Elegir de la galería
              <input type="file" accept="image/*" onChange={elegir} style={{ display:"none" }} />
            </label>
            <button type="button" onClick={() => setAbierto(false)} style={{ ...estiloOpcion, background:"transparent", border:"none", color:"#8a9eaa" }}>Cancelar</button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
