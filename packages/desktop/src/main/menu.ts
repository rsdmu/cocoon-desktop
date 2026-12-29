import { app, Menu, type MenuItemConstructorOptions } from "electron";
import type { Settings } from "@cocoon/shared";

/** The commands of the menu that the page carries out. They bear the names of the shortcuts in the settings. */
type MenuCommand = "newSession" | "open" | "save" | "settings";
/** What the page is asked to do: those, and to put a meeting on hold before the window goes. */
export type PageCommand = MenuCommand | "pauseMeeting";

const WORDS = {
  en: {
    about: "About Cocoon", settings: "Settings…", services: "Services", hide: "Hide Cocoon", hideOthers: "Hide others", unhide: "Show all", quit: "Quit Cocoon",
    file: "File", newSession: "New request", open: "Open…", save: "Save", close: "Close window",
    edit: "Edit", undo: "Undo", redo: "Redo", cut: "Cut", copy: "Copy", paste: "Paste", pastePlain: "Paste without formatting", selectAll: "Select all",
    view: "View", zoomIn: "Zoom in", zoomOut: "Zoom out", zoomReset: "Actual size", fullScreen: "Full screen",
    window: "Window", minimize: "Minimize", zoom: "Zoom", front: "Bring all to front",
  },
  fr: {
    about: "À propos de Cocoon", settings: "Réglages…", services: "Services", hide: "Masquer Cocoon", hideOthers: "Masquer les autres", unhide: "Tout afficher", quit: "Quitter Cocoon",
    file: "Fichier", newSession: "Nouvelle demande", open: "Ouvrir…", save: "Enregistrer", close: "Fermer la fenêtre",
    edit: "Édition", undo: "Annuler", redo: "Rétablir", cut: "Couper", copy: "Copier", paste: "Coller", pastePlain: "Coller sans mise en forme", selectAll: "Tout sélectionner",
    view: "Affichage", zoomIn: "Agrandir", zoomOut: "Réduire", zoomReset: "Taille réelle", fullScreen: "Plein écran",
    window: "Fenêtre", minimize: "Placer dans le Dock", zoom: "Agrandir ou réduire", front: "Tout ramener au premier plan",
  },
} as const;

/** « Mod+Shift+Z » of the settings → « CmdOrCtrl+Shift+Z ». Undefined when a menu cannot show it. */
function accelerator(shortcut: string | undefined): string | undefined {
  const parts = (shortcut ?? "").split("+").map((part) => part.trim());
  const key = parts.pop() ?? "";
  if (!/^([A-Z0-9,./;]|F\d{1,2})$/i.test(key) || !parts.includes("Mod")) return undefined;
  if (!parts.every((part) => ["Mod", "Shift", "Alt"].includes(part))) return undefined;
  return [...parts.map((part) => (part === "Mod" ? "CmdOrCtrl" : part)), key.toUpperCase()].join("+");
}

export function installMenu(settings: Pick<Settings, "locale" | "shortcuts">, send: (command: MenuCommand) => void): void {
  const words = WORDS[settings.locale];
  const mac = process.platform === "darwin";
  const command = (name: MenuCommand, shortcut?: string): MenuItemConstructorOptions => ({
    label: words[name],
    accelerator: accelerator(shortcut),
    click: () => send(name),
  });
  const line: MenuItemConstructorOptions = { type: "separator" };
  const preferences = command("settings", "Mod+,");

  const template: MenuItemConstructorOptions[] = [
    ...(mac
      ? [{
          label: "Cocoon",
          submenu: [
            { role: "about", label: words.about }, line, preferences, line,
            { role: "services", label: words.services }, line,
            { role: "hide", label: words.hide }, { role: "hideOthers", label: words.hideOthers }, { role: "unhide", label: words.unhide }, line,
            { role: "quit", label: words.quit },
          ],
        } satisfies MenuItemConstructorOptions]
      : []),
    {
      label: words.file,
      submenu: [
        command("newSession", settings.shortcuts.newSession),
        command("open", settings.shortcuts.open),
        command("save", settings.shortcuts.save),
        line,
        ...(mac ? [] : [preferences, line]),
        { role: "close", label: words.close },
        ...(mac ? [] : [{ role: "quit", label: words.quit } satisfies MenuItemConstructorOptions]),
      ],
    },
    {
      label: words.edit,
      submenu: [
        { role: "undo", label: words.undo }, { role: "redo", label: words.redo }, line,
        { role: "cut", label: words.cut }, { role: "copy", label: words.copy }, { role: "paste", label: words.paste },
        { role: "pasteAndMatchStyle", label: words.pastePlain }, { role: "selectAll", label: words.selectAll },
      ],
    },
    {
      label: words.view,
      submenu: [
        { role: "resetZoom", label: words.zoomReset }, { role: "zoomIn", label: words.zoomIn }, { role: "zoomOut", label: words.zoomOut }, line,
        { role: "togglefullscreen", label: words.fullScreen },
        ...(app.isPackaged ? [] : [line, { role: "toggleDevTools" } satisfies MenuItemConstructorOptions]),
      ],
    },
    {
      role: "window",
      label: words.window,
      submenu: [
        { role: "minimize", label: words.minimize }, { role: "zoom", label: words.zoom },
        ...(mac ? [line, { role: "front", label: words.front } satisfies MenuItemConstructorOptions] : []),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
