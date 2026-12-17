import { useEffect, useState } from "react";
import { fotoJugadorComoDataUrl } from "../utils/drive";

// Muestra una foto de un jugador que no tiene link público (las fotos del DNI).
// La trae la función operacionDrive, que revisa si el usuario puede verla.
// Al tocarla se abre en grande en una pestaña nueva.
export default function FotoPrivada({ jugadorId, campo, alt, style, conClick = true }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let vigente = true;
    setSrc(""); setError("");
    if (!jugadorId || !campo) return;
    fotoJugadorComoDataUrl(jugadorId, campo)
      .then(url => { if (vigente) setSrc(url); })
      .catch(err => { if (vigente) setError(err.message || "No se pudo cargar"); });
    return () => { vigente = false; };
  }, [jugadorId, campo]);

  function abrirGrande() {
    if (!src || !conClick) return;
    // Los data URL no se pueden abrir directo en otra pestaña: se pasan a un blob
    fetch(src).then(r => r.blob()).then(blob => window.open(URL.createObjectURL(blob), "_blank"));
  }

  if (error) {
    return (
      <div style={{ ...style, display:"flex", alignItems:"center", justifyContent:"center", background:"#f5f0e8", color:"#8a9eaa", fontSize:12, textAlign:"center", padding:8, boxSizing:"border-box" }}>
        No se pudo cargar la foto
      </div>
    );
  }
  if (!src) {
    return (
      <div style={{ ...style, display:"flex", alignItems:"center", justifyContent:"center", background:"#f5f0e8", color:"#8a9eaa", fontSize:12 }}>
        Cargando...
      </div>
    );
  }
  return <img src={src} alt={alt} style={{ ...style, cursor: conClick ? "zoom-in" : undefined }} onClick={abrirGrande} />;
}
