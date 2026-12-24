import { useEffect, useState } from "react";
import type { Attachment, Connector, ConnectorId } from "@cocoon/shared";
import { startStore } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { ConnectorPicker, ConnectorsPage } from "../../app/connectors/Connectors.js";
import { fakeClient } from "../../app/connectors/fixtures.js";
import { go, readRoute } from "../../app/areas.js";
import { Button, Toasts } from "@cocoon/kit";

/**
 * The connections alone. `&state=on` puts the accounts in that state, `&picker=google_workspace`
 * opens the picker, `&fail=1` answers « offline »; `#/connections/<id>` opens a detail.
 */
const query = new URLSearchParams(location.search);
const state = query.get("state") as Connector["state"] | null;
const offline = async () => { throw new ClientError("offline", { en: "No internet connection.", fr: "Pas de connexion Internet." }); };
const fake = fakeClient({
  locale: query.get("lang") === "fr" ? "fr" : "en",
  theme: query.get("theme") === "dark" ? "dark" : "light",
  over: query.get("fail") ? { connect: offline, connectorItems: offline } : {},
  change: (list) => list.forEach((one) => {
    if (!state || (state === "needs_setup" && !one.setup)) return;
    one.state = one.id === "browser" && state !== "off" ? "on" : state;
    if (state === "signing_in" && one.id !== "browser") one.signIn = one.id === "microsoft_365" ? { url: "https://microsoft.com/devicelogin", code: "HF7KQ2MRD", expiresAt: new Date(Date.now() + 840_000).toISOString() } : { url: "https://accounts.google.com/", expiresAt: new Date(Date.now() + 600_000).toISOString() };
    if (state === "on" && one.id !== "browser") Object.assign(one, { account: "lucie.tremblay@exemple.quebec", lastUsedAt: new Date(Date.now() - 7_200_000).toISOString(), readOnly: one.id === "google_workspace" });
  }),
});
await startStore(fake.client);

export default function ConnectorsArea() {
  const [route, setRoute] = useState(() => readRoute(location.hash));
  const [picker, setPicker] = useState(query.get("picker") as ConnectorId | null);
  const [picked, setPicked] = useState<Attachment[]>([]);
  const signing = route.page === "connections" && route.id ? route.id : null;
  useEffect(() => {
    const read = () => setRoute(readRoute(location.hash));
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  return (
    <>
      <ConnectorsPage id={signing ?? undefined} />
      <p style={{ display: "flex", flexWrap: "wrap", gap: "var(--ct-space-2)", padding: "var(--ct-space-6)" }}>
        <Button kind="plain" onPress={() => setPicker("google_workspace")}>Picker: account</Button>
        <Button kind="plain" onPress={() => setPicker("browser")}>Picker: page</Button>
        <Button kind="plain" onPress={() => signing && fake.set(signing, { state: "on", account: "lucie.tremblay@exemple.quebec", signIn: undefined })}>Finish the sign-in</Button>
        <Button kind="plain" onPress={() => go({ page: "connections" })}>Close</Button>
        <output>{picked.map((one) => one.name).join(", ")}</output>
      </p>
      {picker && <ConnectorPicker connectorId={picker} onPick={(one) => setPicked((was) => [...was, one])} onClose={() => setPicker(null)} />}
      <Toasts />
    </>
  );
}
