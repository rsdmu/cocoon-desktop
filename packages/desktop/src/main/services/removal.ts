import fs from "node:fs";
import path from "node:path";
import type { ContentAfter } from "@cocoon/shared";

const DAY_S = 86_400;
const KEPT_DAYS = 90;
const LABEL = "org.cocoonlab.cocoon.content";
/** In the data folder: when the content leaves, in seconds since 1970. Without it nothing is ever deleted. */
const NOTE = "removed";

/**
 * Deletes the folder $1 once its note says so and the process $3 has ended (a minute at most); $2 is the agent that runs this
 * every day. No note: Cocoon was opened again, and only the agent leaves.
 */
const LATER = `
left=60
while [ -n "$3" ] && [ "$left" -gt 0 ] && kill -0 "$3" 2>/dev/null; do sleep 1; left=$((left - 1)); done
due=$(cat "$1/cocoon-state/${NOTE}" 2>/dev/null)
case "$due" in
  ""|*[!0-9]*) ;;
  *) [ "$(date +%s)" -ge "$due" ] || exit 0; rm -rf "$1" ;;
esac
[ -n "$2" ] || exit 0
rm -f "$2"
launchctl bootout "gui/$(id -u)/${LABEL}"
`;

const xml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const agentOf = (args: string[]): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${LABEL}</string>
<key>ProgramArguments</key><array>${args.map((one) => `<string>${xml(one)}</string>`).join("")}</array>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>${DAY_S}</integer>
</dict></plist>
`;

/** The computer, as the removal sees it. */
export interface Computer {
  platform: NodeJS.Platform;
  /** The program that runs, and the AppImage it came from. */
  program: string;
  appImage?: string;
  home: string;
  user: number;
  /** Everything the app keeps for this person; the content is in its `cocoon-state`. */
  folder: string;
  /** To the end, or it throws. */
  run(command: string, args: string[]): Promise<void>;
  /** Goes on after Cocoon has quit. */
  leave(command: string, args: string[]): Promise<void>;
  trash(target: string): Promise<void>;
}

export interface Removal {
  choices: ContentAfter[];
  begin(content: ContentAfter): Promise<void>;
}

/** What Cocoon is on this computer: a bundle on a Mac, an AppImage on Linux. Elsewhere its installer removes it. */
function appOf({ platform, program, appImage }: Computer): string | null {
  const bundle = path.resolve(program, "../../..");
  if (platform === "darwin") return bundle.endsWith(".app") ? bundle : null;
  return platform === "linux" ? (appImage ?? null) : null;
}

/** Opened again: what was to leave with the app stays. */
export const contentStays = (dataDir: string): void => fs.rmSync(path.join(dataDir, NOTE), { force: true });

/** Windows: the uninstaller does it all, with the answer already given. */
function byUninstaller(computer: Computer): Removal | null {
  const uninstaller = path.join(path.dirname(computer.program), "Uninstall Cocoon.exe");
  if (!fs.existsSync(uninstaller)) return null;
  return { choices: ["keep", "days90", "delete"], begin: (content) => computer.leave(uninstaller, [`--content=${content}`]) };
}

export function createRemoval(computer: Computer): Removal | null {
  if (computer.platform === "win32") return byUninstaller(computer);
  const app = appOf(computer);
  if (!app) return null;
  const { folder } = computer;
  const state = path.join(folder, "cocoon-state");
  const agent = path.join(computer.home, "Library", "LaunchAgents", `${LABEL}.plist`);
  const script = (...args: string[]) => ["-c", LATER, "cocoon", folder, ...args];
  const note = (due: number) => fs.writeFileSync(path.join(state, NOTE), String(due), { mode: 0o600 });

  const forgetAgent = async () => {
    fs.rmSync(agent, { force: true });
    await computer.run("/bin/launchctl", ["bootout", `gui/${computer.user}/${LABEL}`]).catch(() => undefined);
  };

  return {
    // Only a Mac and Windows have something of their own to come back in 90 days.
    choices: computer.platform === "darwin" ? ["keep", "days90", "delete"] : ["keep", "delete"],
    async begin(content) {
      try {
        if (content === "delete") note(0);
        if (content === "days90") {
          await forgetAgent();
          note(Math.floor(Date.now() / 1000) + KEPT_DAYS * DAY_S);
          fs.mkdirSync(path.dirname(agent), { recursive: true });
          fs.writeFileSync(agent, agentOf(["/bin/sh", ...script(agent, "")]));
          await computer.run("/bin/launchctl", ["bootstrap", `gui/${computer.user}`, agent]);
        }
        await computer.trash(app);
      } catch (error) {
        contentStays(state);
        if (content === "days90") await forgetAgent();
        throw error;
      }
      if (content === "delete") return computer.leave("/bin/sh", script("", String(process.pid)));
      // Several gigabytes, and none of it is the person's: the assistant leaves with the app.
      fs.rmSync(path.join(state, "models"), { recursive: true, force: true });
    },
  };
}
