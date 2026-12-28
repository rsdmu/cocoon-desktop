#!/usr/bin/env node
/**
 * The model of a checkout, without a window: what this computer can hold, what is there, install, a better version, the one before.
 *
 *   npm run model -- [status|install|better|back] [--data <folder>]
 *
 * It asks the same service as the settings of Cocoon, and has no rule of its own. The folder is the one of `npm run serve`.
 */
import path from "node:path";
import { parseArgs } from "node:util";
import { ModelLifecycleService } from "../packages/desktop/dist/main/modelLifecycle.js";
import { resolveRuntimePaths } from "../packages/desktop/dist/main/runtimePaths.js";
import { browserDataDir } from "../packages/desktop/dist/main/services/paths.js";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { data: { type: "string" } } });
const models = new ModelLifecycleService(resolveRuntimePaths(path.resolve(values.data ?? browserDataDir())));

let said = "";
const onProgress = ({ percent, messageEn }) => {
  const line = `${String(percent).padStart(3)} %  ${messageEn}`;
  if (line !== said) console.error((said = line));
};
const ACTIONS = {
  status: () => models.getStatus(),
  install: () => models.prepareLocalModel({ onProgress }),
  better: () => models.prepareLocalModel({ upgrade: true, onProgress }),
  back: () => models.rollbackLocalModel(onProgress),
};

// Stopped is not done: a script that called it can tell.
process.on("SIGINT", () => {
  process.exitCode = 130;
  models.cancelPrepare();
});
const action = ACTIONS[positionals[0] ?? "status"];
if (!action) {
  console.error(`« ${positionals[0]} » is not one of: ${Object.keys(ACTIONS).join(", ")}.`);
  process.exit(2);
}
try {
  console.log(JSON.stringify(await action(), null, 2));
} catch {
  process.exitCode = 1; // The last line said why.
}
