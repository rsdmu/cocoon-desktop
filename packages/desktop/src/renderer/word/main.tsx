import { createRoot } from "react-dom/client";
import "@cocoon/kit/fonts.css";
import "@cocoon/kit/tokens.css";
import "@cocoon/kit/base.css";
import { createHttpClient } from "../client/http.js";
import { createPageSession } from "../client/session.js";
import { WordApp } from "./WordApp.js";

const session = createPageSession("word", "Microsoft Word");
const connect = (onSignedOut: () => void) => createHttpClient({ token: session.token, onSignedOut });

createRoot(document.getElementById("root")!).render(<WordApp connect={connect} session={session} />);
