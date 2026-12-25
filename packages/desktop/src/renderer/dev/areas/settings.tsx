import { useEffect, useState } from "react";
import { SettingsPage } from "../../app/settings/Settings.js";
import { readRoute } from "../../app/areas.js";
import { Toasts } from "@cocoon/kit";
import { arrange } from "./home.js";

/** #/settings/<section> chooses the section, as in the app; &state= is that of the assistant, as in home. */
export default function SettingsArea() {
  const [route, setRoute] = useState(() => readRoute(location.hash));
  useState(() => {
    const state = new URLSearchParams(location.search).get("state");
    if (state) arrange(state);
  });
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
