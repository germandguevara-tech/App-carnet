import { createContext, useContext, useEffect, useState } from "react";
import { auth, db } from "../firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { collection, query, where, getDocs } from "firebase/firestore";

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [userData, setUserData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setUser(firebaseUser);
        const q = query(collection(db, "Usuarios"), where("uid", "==", firebaseUser.uid));
        const snapU = await getDocs(q);
        if (!snapU.empty) {
          const data = snapU.docs[0].data();
          const normalizado = {
            ...data,
            rol: (data.Rol || data.rol || "").toLowerCase()
          };
          // Usuario desactivado desde el panel: se cierra la sesión (el admin nunca se bloquea)
          if (data.activo === false && normalizado.rol !== "admin") {
            await signOut(auth);
            return;
          }
          console.log("AuthContext userData:", normalizado);
          setUserData(normalizado);
        }
      } else {
        setUser(null);
        setUserData(null);
      }
      setLoading(false);
    });
    return () => unsub();
  }, []);

  return (
    <AuthContext.Provider value={{ user, userData, loading }}>
      {!loading && children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
