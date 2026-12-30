import { urlVisualizacion } from "../utils/drive";
import Icono from "./Icono";

export function Buscador({ value, onChange, placeholder }) {
  return (
    <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
      style={{ width:"100%", padding:"12px 14px", border:"1.5px solid #ede5d5", borderRadius:10, fontSize:16, outline:"none", boxSizing:"border-box", background:"white", color:"#1a2e38" }} />
  );
}

// Lista de equipos con escudo, para elegir uno (la usan la liga y el visualizador).
// detalle(club): texto chico opcional a la derecha.
export default function ListaClubes({ clubes, onElegir, detalle }) {
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
      {clubes.map(c => (
        <button key={c.id} onClick={() => { onElegir(c); window.scrollTo(0, 0); }}
          style={{ display:"flex", alignItems:"center", gap:12, width:"100%", background:"white", border:"1px solid #ede5d5", borderRadius:12, padding:"10px 14px", cursor:"pointer", textAlign:"left" }}>
          {c.logoUrl
            ? <img src={urlVisualizacion(c.logoUrl, 200)} alt="" loading="lazy" style={{ width:40, height:40, borderRadius:"50%", objectFit:"cover", flexShrink:0 }} />
            : <span style={{ width:40, height:40, borderRadius:"50%", background:"#f5f0e8", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}><Icono nombre="escudo" /></span>}
          <span style={{ flex:1, minWidth:0, fontSize:15, fontWeight:600, color:"#1e3a4a", overflowWrap:"anywhere" }}>{c.nombre}</span>
          {detalle && <span style={{ fontSize:12, color:"#8a9eaa", whiteSpace:"nowrap" }}>{detalle(c)}</span>}
          <span style={{ color:"#c9a84c", fontSize:20 }}>›</span>
        </button>
      ))}
    </div>
  );
}
