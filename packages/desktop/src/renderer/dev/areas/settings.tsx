import { useEffect, useState } from "react";
import { SettingsPage } from "../../app/settings/Settings.js";
import { readRoute } from "../../app/areas.js";
import { Toasts } from "@cocoon/kit";

/** #/settings/<section> chooses the section, as in the app. */
export default function SettingsArea() {
  const [route, setRoute] = useState(() => readRoute(location.hash));
  useEffect(() => {
    const move = () => setRoute(readRoute(location.hash));
    window.addEventListener("hashchange", move);
    return () => window.removeEventListener("hashchange", move);
  }, []);
  return (
    <main>
      <SettingsPage section={route.page === "settings" ? route.section : undefined} />
      <Toasts />
    </main>
  );
}
