import { serverTimestamp } from "firebase/firestore";

// Usuario "Liga": ficha en nombre de los clubes de sus torneos. En Usuarios guarda torneoIds y
// permisos (lista con estos ids). firestore.rules controla los mismos permisos.
export const PERMISOS_LIGA = [
  { id:"inscribir", corto:"Inscribir", label:"Inscribir jugadores", ayuda:"Cargar nuevos y volver a presentar a los rechazados. Entran pendientes: los habilitás vos." },
  { id:"whatsapp", corto:"WhatsApp", label:"Enviar el link por WhatsApp", ayuda:"El link de inscripción del club elegido." },
  { id:"bajas", corto:"Bajas", label:"Pedir bajas", ayuda:"Pedir la baja de un habilitado o cancelar ese pedido. Las aprobás vos." },
  { id:"reactivar", corto:"Reactivación", label:"Pedir reactivación", ayuda:"Pedir que vuelva un inactivo o cancelar ese pedido. Las aprobás vos." },
];
// Este no es una acción: levanta el control de torneo cerrado para las que tenga tildadas
export const PERMISO_CERRADA = { id:"cerrada", corto:"Con inscripción cerrada", label:"Trabajar con la inscripción cerrada", ayuda:"Puede hacer lo tildado arriba aunque el torneo esté cerrado para los clubes." };

// Firma de lo que escribe la liga: así el historial sabe quién lo hizo
export const firmaLiga = uid => ({ ligaMarca: { uid, en: serverTimestamp() } });
