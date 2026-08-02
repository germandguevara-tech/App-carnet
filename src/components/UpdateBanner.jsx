import { useRegisterSW } from "virtual:pwa-register/react";

export default function UpdateBanner() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(url, registration) {
      console.log("SW registrado:", url, registration);
    },
    onRegisterError(error) {
      console.error("Error registrando el service worker:", error);
    },
  });

  console.log("needRefresh:", needRefresh);

  if (!needRefresh) return null;

  return (
    <div style={{
      position: "fixed", bottom: 0, left: 0, right: 0,
      background: "#1a2f4a", color: "white",
      display: "flex", alignItems: "center", justifyContent: "space-between",
      gap: 12, padding: "12px 16px", zIndex: 2000,
      boxShadow: "0 -2px 10px rgba(0,0,0,0.25)",
    }}>
      <span style={{ fontSize: 14, fontWeight: 500 }}>🆕 Hay una nueva versión disponible</span>
      <button
        onClick={() => updateServiceWorker(true)}
        style={{
          background: "#c9a84c", color: "#1a2f4a", border: "none",
          borderRadius: 8, padding: "8px 16px", fontSize: 13, fontWeight: 700,
          cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0,
        }}
      >
        Actualizar ahora
      </button>
    </div>
  );
}
