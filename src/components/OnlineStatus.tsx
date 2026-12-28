"use client";

import { useState, useEffect } from "react";

/**
 * Connection state for the sidebar footer. In the collapsed rail only the
 * status dot renders so the 72px column stays clean.
 */
export default function OnlineStatus({ collapsed = false }: { collapsed?: boolean }) {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setOnline(navigator.onLine);
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <div className="dash-sidebar-status" title={online ? "Online" : "Offline"}>
      <span
        className={`dash-sidebar-status-dot ${online ? "is-online" : "is-offline"}`}
        aria-hidden="true"
      />
      {!collapsed && <span>{online ? "Online" : "Offline"}</span>}
      <span className="sr-only">{online ? "Online" : "Offline"}</span>
    </div>
  );
}
