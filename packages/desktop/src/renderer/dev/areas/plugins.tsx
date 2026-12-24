import { useEffect, useState } from "react";
import { PluginsPage } from "../../app/plugins/Plugins.js";
import { readRoute } from "../../app/areas.js";
import { Toasts } from "@cocoon/kit";

/** The page of the plugins alone, on the plugins of the mock client; the address opens one, as in the shell. */
export default function PluginsArea() {
  const [route, setRoute] = useState(() => readRoute(location.hash));
  useEffect(() => {
    const read = () => setRoute(readRoute(location.hash));
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  return (
    <>
      <PluginsPage id={route.page === "plugins" ? route.id : undefined} />
      <Toasts />
    </>
  );
}
