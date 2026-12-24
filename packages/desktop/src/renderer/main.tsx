import { createRoot } from "react-dom/client";
import "@cocoon/kit/fonts.css";
import "@cocoon/kit/tokens.css";
import "@cocoon/kit/base.css";
import { Boot } from "./app/shell/Boot.js";

createRoot(document.getElementById("root")!).render(<Boot />);
