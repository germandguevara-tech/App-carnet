import { useEffect, useState } from "react";
import { db } from "../../firebase";
import { collection, getDocs, query, where } from "firebase/firestore";
import Icono from "../../components/Icono";

// Historial de una persona (solo admin): todo lo que pasó con sus fichas, en todos
// los clubes y ediciones, buscando por DNI. Lo escribe la función
// registrarHistorialJugador cada vez que cambia una ficha.
// Lo anterior a que existiera el historial se completa con las fechas que guarda
// cada ficha (inscripción y última revisión).

const COLOR_QUIEN = { admin: "#1e3a4a", club: "#2563eb", publico: "#7c3aed", liga: "#a8842c" };

function aFecha(v) {
  if (!v) return null;
  if (v.toDate) return v.toDate();
  const d = new Date(v);
  return isNaN(d) ? null : d;
}

export default function HistorialJugador({ jugador, torneos, clubes, onClose }) {
  const [entradas, setEntradas] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const dni = String(jugador.dni || "");
        const consultas = [getDocs(query(collection(db, "historial_carnet"), where("jugadorId", "==", jugador.id)))];
        if (dni) {
          consultas.push(getDocs(query(collection(db, "historial_carnet"), where("dnis", "array-contains", dni))));
          consultas.push(getDocs(query(collection(db, "jugadores_carnet"), where("dni", "==", dni))));
        }
        const [porFicha, porDni, fichas] = await Promise.all(consultas);
        const lista = new Map();
        [porFicha, porDni].filter(Boolean).forEach(s => s.docs.forEach(d => lista.set(d.id, { id: d.id, ...d.data(), fecha: aFecha(d.data().fecha) })));
        const registradas = [...lista.values()];

        // Fichas inscriptas antes de que existiera el historial
        const todasLasFichas = fichas ? fichas.docs.map(d => ({ id: d.id, ...d.data() })) : [jugador];
        if (!todasLasFichas.some(f => f.id === jugador.id)) todasLasFichas.push(jugador);
        todasLasFichas.forEach(f => {
          const tieneAlta = registradas.some(e => e.jugadorId === f.id && (e.tipo === "Inscripción" || e.tipo === "Pasó a una nueva edición"));
          if (tieneAlta) return;
          const base = { jugadorId: f.id, torneoId: f.torneoId, clubId: f.clubId, previo: true };
          const creado = aFecha(f.creadoEn);
          if (creado) registradas.push({ ...base, id: `alta-${f.id}`, fecha: creado, tipo: f.transferidoDe ? "Pasó a una nueva edición" : "Inscripción", detalle: [`Categoría ${f.categoria || "—"}`] });
          const revisado = aFecha(f.revisadoEn);
          if (revisado) registradas.push({ ...base, id: `rev-${f.id}`, fecha: revisado, tipo: "Última revisión del admin", detalle: [`Estado actual: ${f.estado || "—"}`] });
        });

        registradas.sort((a, b) => (b.fecha?.getTime() || 0) - (a.fecha?.getTime() || 0));
        setEntradas(registradas);
      } catch (e) {
        setError("No se pudo cargar el historial: " + e.message);
      }
    })();
  }, [jugador.id, jugador.dni]);

  const nombreTorneo = id => torneos.find(t => t.id === id)?.nombre || "";
  const nombreClub = uid => clubes.find(c => c.uid === uid)?.nombre || "";

  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.5)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1100, padding:"1rem" }}>
      <div style={{ background:"white", borderRadius:16, width:"100%", maxWidth:560, maxHeight:"90vh", display:"flex", flexDirection:"column" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"1.1rem 1.5rem", borderBottom:"1px solid #ede5d5" }}>
          <div>
            <div style={{ fontSize:15, fontWeight:700, color:"#1e3a4a" }}><Icono nombre="historial" texto color="#a8842c" />Historial</div>
            <div style={{ fontSize:12, color:"#8a9eaa", marginTop:2 }}>
              {jugador.apellido?.toUpperCase()}, {jugador.nombre?.toUpperCase()}{jugador.dni ? ` · DNI ${jugador.dni}` : ""}
            </div>
          </div>
          <button onClick={onClose} style={{ background:"none", border:"none", fontSize:22, cursor:"pointer", color:"#8a9eaa" }}>×</button>
        </div>

        <div style={{ padding:"1rem 1.5rem 1.5rem", overflowY:"auto" }}>
          {error && <div style={{ color:"#c0392b", fontSize:13 }}>{error}</div>}
          {!error && !entradas && <div style={{ color:"#8a9eaa", fontSize:13 }}>Cargando...</div>}
          {entradas?.length === 0 && <div style={{ color:"#8a9eaa", fontSize:13 }}>Todavía no hay movimientos registrados.</div>}
          {entradas?.map(e => {
            const lugar = [nombreClub(e.clubId), nombreTorneo(e.torneoId)].filter(Boolean).join(" · ");
            const otraFicha = e.jugadorId && e.jugadorId !== jugador.id;
            return (
              <div key={e.id} style={{ display:"flex", gap:12, padding:"10px 0", borderBottom:"1px solid #f3eee4" }}>
                <div style={{ width:86, flexShrink:0, fontSize:12, color:"#4a6070" }}>
                  {e.fecha ? (<>
                    <div style={{ fontWeight:600 }}>{e.fecha.toLocaleDateString("es-AR")}</div>
                    <div>{e.fecha.toLocaleTimeString("es-AR", { hour:"2-digit", minute:"2-digit" })}</div>
                  </>) : "—"}
                </div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap" }}>
                    <span style={{ fontSize:14, fontWeight:700, color:"#1e3a4a" }}>{e.tipo}</span>
                    {e.quien?.texto && (
                      <span style={{ fontSize:11, fontWeight:600, color:"white", background: COLOR_QUIEN[e.quien.tipo] || "#8a9eaa", borderRadius:4, padding:"1px 7px" }}>
                        {e.quien.texto}
                      </span>
                    )}
                    {e.previo && <span style={{ fontSize:11, color:"#8a9eaa" }}>(antes del historial)</span>}
                  </div>
                  {(e.detalle || []).map((d, i) => (
                    <div key={i} style={{ fontSize:13, color:"#4a6070", marginTop:2, wordBreak:"break-word" }}>{d}</div>
                  ))}
                  {lugar && (
                    <div style={{ fontSize:11, color:"#8a9eaa", marginTop:3 }}>
                      {lugar}{otraFicha ? " · otra ficha" : ""}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
