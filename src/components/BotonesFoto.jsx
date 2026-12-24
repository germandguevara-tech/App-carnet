// Botones "Sacar foto" y "Galería" para cargar una foto en los formularios de inscripción.
// Se muestran solo si la galería está permitida (en el torneo o en el club).
// Son dos entradas separadas porque, sin "capture", muchos Android abren directo la
// galería y no dejan usar la cámara.
// camara: "environment" (trasera, para el DNI) o "user" (frontal, para la foto carnet)
const estiloBoton = {
  display:"block", background:"white", border:"1.5px solid #1e3a4a", color:"#1e3a4a",
  borderRadius:10, padding:"10px 6px", fontSize:13, fontWeight:600, textAlign:"center", cursor:"pointer",
};

export default function BotonesFoto({ camara, onArchivo }) {
  function elegir(e) {
    const archivo = e.target.files[0];
    if (archivo) onArchivo(archivo);
    e.target.value = "";
  }
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:8, marginTop:8 }}>
      <label style={estiloBoton}>
        📷 Sacar foto
        <input type="file" accept="image/*" capture={camara} onChange={elegir} style={{ display:"none" }} />
      </label>
      <label style={estiloBoton}>
        🖼️ Galería
        <input type="file" accept="image/*" onChange={elegir} style={{ display:"none" }} />
      </label>
    </div>
  );
}
