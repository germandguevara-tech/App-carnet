import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import Login from "./pages/Login";
import AdminDashboard from "./pages/admin/Dashboard";
import ClubDashboard from "./pages/club/Dashboard";
import ArbitroDashboard from "./pages/arbitro/Dashboard";
import Verificar from "./pages/Verificar";
import InscripcionPublica from "./pages/InscripcionPublica";
import ReinscripcionPublica from "./pages/ReinscripcionPublica";
import VisualizadorDashboard from "./pages/visualizador/Dashboard";
import UpdateBanner from "./components/UpdateBanner";

function RutaProtegida({ children, rol }) {
  const { user, userData, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  if (rol && userData?.rol !== rol) return <Navigate to="/login" />;
  return children;
}

function RutaLogin() {
  const { user, userData, loading } = useAuth();
  if (loading) return null;
  if (user && userData) {
    if (userData.rol === "admin") return <Navigate to="/admin" />;
    if (userData.rol === "club") return <Navigate to="/club" />;
    if (userData.rol === "arbitro") return <Navigate to="/arbitro" />;
    if (userData.rol === "visualizador") return <Navigate to="/visualizador" />;
  }
  return <Login />;
}

export default function App() {
  return (
    <AuthProvider>
      <UpdateBanner />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<RutaLogin />} />
          <Route path="/admin/*" element={
            <RutaProtegida rol="admin">
              <AdminDashboard />
            </RutaProtegida>
          } />
          <Route path="/club/*" element={
            <RutaProtegida rol="club">
              <ClubDashboard />
            </RutaProtegida>
          } />
          <Route path="/arbitro/*" element={
            <RutaProtegida rol="arbitro">
              <ArbitroDashboard />
            </RutaProtegida>
          } />
          <Route path="/visualizador" element={
            <RutaProtegida rol="visualizador">
              <VisualizadorDashboard />
            </RutaProtegida>
          } />
          <Route path="/verificar/:id" element={<Verificar />} />
          <Route path="/inscribir/:clubId/:torneoId" element={<InscripcionPublica />} />
          <Route path="/reinscribir/:jugadorId" element={<ReinscripcionPublica />} />
          <Route path="*" element={<Navigate to="/login" />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
