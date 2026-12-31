import { useState } from "react";
import Icono from "./Icono";

// Casillero de contraseña con un ojito para ver lo que se está escribiendo. Arranca oculta.
export default function CampoClave({ style, ...props }) {
  const [ver, setVer] = useState(false);
  const texto = ver ? "Ocultar contraseña" : "Mostrar contraseña";
  return (
    <div style={{ position:"relative" }}>
      <input {...props} type={ver ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        style={{ ...style, width:"100%", boxSizing:"border-box", paddingRight:44 }} />
      <button type="button" onClick={() => setVer(v => !v)} aria-label={texto} title={texto} aria-pressed={ver}
        style={{ position:"absolute", top:0, right:0, bottom:0, width:42, display:"flex", alignItems:"center", justifyContent:"center", background:"none", border:"none", padding:0, cursor:"pointer" }}>
        <Icono nombre={ver ? "ojoTachado" : "ojo"} tam={20} color="#8a9eaa" />
      </button>
    </div>
  );
}
