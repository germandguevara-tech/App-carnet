import { QRCodeSVG } from "qrcode.react";
import { urlVisualizacion } from "../utils/drive";
import { textoVencimientoCarnet, urlVerificacion } from "../utils/carnet";
import Icono from "./Icono";

// Tarjeta del carnet digital (la usan el portal del club y el visualizador).
// - alturaReservada: alto aproximado que ocupa lo que está fuera de la foto
//   (encabezado, filtros, datos, QR). La foto crece hasta llenar el resto de
//   la pantalla, sin pasar del 62 % del ancho de la tarjeta.
// - torneoVenceAnio: año de vencimiento de los carnets del torneo (si el jugador viene
//   de una edición anterior, vale el de su carnet original).
export default function CarnetCard({ jugador, clubData, torneoNombre, torneoVenceAnio = "", alturaReservada = 500 }) {
  const fecha = jugador.fechaNacimiento ? jugador.fechaNacimiento.split("-").reverse().join("/") : "—";
  const vence = textoVencimientoCarnet(jugador, { carnetVenceAnio: torneoVenceAnio });
  return (
    <div style={{ background:"white", borderRadius:20, overflow:"hidden", boxShadow:"0 8px 32px rgba(0,0,0,0.3)" }}>
      <div style={{ background:"#1e3a4a", padding:"12px 1.25rem 1rem", display:"flex", flexDirection:"column", alignItems:"center" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:10, marginBottom:12, maxWidth:"100%" }}>
          {clubData?.logoUrl && (
            <img src={urlVisualizacion(clubData.logoUrl, 200)} alt="" style={{ width:40, height:40, borderRadius:"50%", objectFit:"cover", flexShrink:0 }} />
          )}
          <div style={{ minWidth:0 }}>
            {clubData?.nombre && (
              <div style={{ color:"white", fontSize:14, fontWeight:600, letterSpacing:"1px", lineHeight:1.2 }}>
                {clubData.nombre.toUpperCase()}
              </div>
            )}
            {torneoNombre && (
              <div style={{ color:"#e8d5a0", fontSize:11, letterSpacing:"0.5px", marginTop:2 }}>{torneoNombre}</div>
            )}
          </div>
        </div>

        <div style={{
          width:`min(62%, calc((100dvh - ${alturaReservada}px) * 0.75))`, minWidth:120,
          aspectRatio:"3 / 4", borderRadius:12, overflow:"hidden",
          border:"3px solid rgba(255,255,255,0.15)", background:"#2e5266",
          display:"flex", alignItems:"center", justifyContent:"center",
        }}>
          {jugador.fotoCarnetUrl
            ? <img src={urlVisualizacion(jugador.fotoCarnetUrl, 400)} alt="foto" style={{ width:"100%", height:"100%", objectFit:"cover" }} />
            : <span style={{ fontSize:48, opacity:0.3 }}><Icono nombre="persona" tam="1em" color="#8a9eaa" /></span>}
        </div>

        <div style={{
          marginTop:14, background:"#c9a84c", color:"#1e3a4a",
          borderRadius:8, padding:"6px 22px", fontSize:15, fontWeight:700,
          textTransform:"uppercase", letterSpacing:"1.5px",
        }}>
          {jugador.categoria}
        </div>
      </div>

      <div style={{ padding:"1rem 1.25rem" }}>
        <div style={{ fontSize:18, fontWeight:700, color:"#1e3a4a", marginBottom:8, lineHeight:1.3, wordBreak:"break-word" }}>
          {jugador.apellido?.toUpperCase()}, {jugador.nombre?.toUpperCase()}
        </div>
        <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <span style={{ fontSize:12, color:"#8a9eaa", width:90 }}>Documento</span>
            <span style={{ fontSize:15, fontWeight:600, color:"#1e3a4a" }}>{jugador.dni}</span>
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <span style={{ fontSize:12, color:"#8a9eaa", width:90 }}>Nacimiento</span>
            <span style={{ fontSize:15, fontWeight:600, color:"#1e3a4a" }}>{fecha}</span>
          </div>
          {vence && (
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              <span style={{ fontSize:12, color:"#8a9eaa", width:90 }}>Vence</span>
              <span style={{ fontSize:15, fontWeight:600, color:"#1e3a4a" }}>{vence}</span>
            </div>
          )}
        </div>
      </div>

      <div style={{ background:"#f5f0e8", padding:"0.75rem 1.25rem", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
        <div style={{ display:"flex", alignItems:"center", gap:6 }}>
          <div style={{ width:10, height:10, borderRadius:"50%", background:"#1a6e4a" }} />
          <span style={{ fontSize:13, color:"#1a6e4a", fontWeight:700 }}>HABILITADO</span>
        </div>
        <div style={{ background:"white", padding:6, borderRadius:8, lineHeight:0 }}>
          <QRCodeSVG
            value={urlVerificacion(jugador)}
            size={100}
            bgColor="#ffffff"
            fgColor="#1e3a4a"
            level="M"
          />
        </div>
      </div>
    </div>
  );
}
