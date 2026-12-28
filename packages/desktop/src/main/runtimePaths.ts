import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Where everything Cocoon ships or keeps is found, in the packaged app and in a checkout. */
export interface RuntimePaths {
  cocoonRoot: string;
  dataDir: string;
  examplesDir: string;
  tessdataDir: string;
  modelsDir: string;
  manifestPath: string;
  binDir: string;
  pythonBin: string;
  tesseractBin: string | null;
  docxCliPath: string;
  inferenceEntryPath: string;
  pythonPath: string;
  noticePath: string;
  licensePath: string;
}

export function resolveRuntimePaths(dataDir: string, resourcesPath?: string): RuntimePaths {
  const packagedExamples = resourcesPath ? path.join(resourcesPath, "examples") : "";
  const isPackaged = Boolean(resourcesPath && fs.existsSync(packagedExamples));
  const workspaceRoot = path.resolve(__dirname, "../../../..");

  const cocoonRoot = isPackaged && resourcesPath ? resourcesPath : workspaceRoot;
  const examplesDir = isPackaged
    ? packagedExamples
    : path.join(workspaceRoot, "examples");
  const tessdataDir = isPackaged
    ? path.join(cocoonRoot, "tessdata")
    : path.join(workspaceRoot, "packages", "desktop", "assets", "tessdata");
  const modelsDir = isPackaged
    ? path.join(cocoonRoot, "models")
    : fs.existsSync(path.resolve(workspaceRoot, "..", "data", "models"))
      ? path.resolve(workspaceRoot, "..", "data", "models")
      : fs.existsSync(path.join(workspaceRoot, "data", "models"))
        ? path.join(workspaceRoot, "data", "models")
        : path.join(workspaceRoot, "packaging", "models");

  const packagedManifestPath = path.join(cocoonRoot, "manifests", "models.v1.json");
  const resourcesManifestPath = resourcesPath
    ? path.join(resourcesPath, "manifests", "models.v1.json")
    : "";
  const workspaceManifestPath = path.join(workspaceRoot, "manifests", "models.v1.json");
  const manifestPath = process.env.COCOON_MODELS_MANIFEST?.trim()
    ? path.resolve(process.env.COCOON_MODELS_MANIFEST.trim())
    : isPackaged
    ? packagedManifestPath
    : resourcesManifestPath && fs.existsSync(resourcesManifestPath)
      ? resourcesManifestPath
      : workspaceManifestPath;

  const binDir = isPackaged
    ? path.join(cocoonRoot, "bin")
    : resourcesPath && fs.existsSync(path.join(resourcesPath, "bin"))
      ? path.join(resourcesPath, "bin")
      : fs.existsSync(
            path.resolve(
              workspaceRoot,
              "..",
              "data",
              "runtime",
              `${process.platform}-${process.arch}`,
            ),
          )
        ? path.resolve(
            workspaceRoot,
            "..",
            "data",
            "runtime",
            `${process.platform}-${process.arch}`,
          )
        : path.join(workspaceRoot, "packaging", "bin");

  const isWin = process.platform === "win32";
  const packagedPythonRel = isWin
    ? path.join("python_env", "python.exe")
    : path.join("python_env", "bin", "python3");
  const packagedPythonCandidates = [
    ...(resourcesPath ? [path.join(resourcesPath, packagedPythonRel)] : []),
    path.join(cocoonRoot, packagedPythonRel),
    // In a checkout, its own environment: the Python of the computer may serve other projects.
    ...(isPackaged ? [] : [path.join(workspaceRoot, ".venv", isWin ? path.join("Scripts", "python.exe") : path.join("bin", "python3"))]),
  ];
  const detectedBundledPython = packagedPythonCandidates.find((cand) =>
    fs.existsSync(cand),
  );
  const pythonBin = detectedBundledPython ?? (isWin ? "python" : "python3");

  const tesseractExeName = isWin ? "tesseract.exe" : "tesseract";
  const packagedTesseractCandidates = [
    ...(resourcesPath ? [path.join(resourcesPath, "bin", tesseractExeName)] : []),
    path.join(binDir, tesseractExeName),
  ];
  const tesseractBin =
    packagedTesseractCandidates.find((cand) => fs.existsSync(cand)) ?? null;
  const packagedDocxCli = path.join(
    cocoonRoot,
    "app",
    "node_modules",
    "@cocoon",
    "adapter-docx",
    "dist",
    "mcpServer.js",
  );
  const docxCliPath = isPackaged
    ? fs.existsSync(packagedDocxCli)
      ? packagedDocxCli
      : path.join(cocoonRoot, "adapters", "docx", "mcpServer.js")
    : path.join(workspaceRoot, "packages", "adapters", "docx", "dist", "mcpServer.js");
  const packagedInferenceEntry = path.join(
    cocoonRoot,
    "app",
    "node_modules",
    "@cocoon",
    "inference",
    "dist",
    "index.js",
  );
  const inferenceEntryPath = isPackaged
    ? fs.existsSync(packagedInferenceEntry)
      ? packagedInferenceEntry
      : path.join(cocoonRoot, "adapters", "inference", "index.js")
    : path.join(workspaceRoot, "packages", "inference", "dist", "index.js");

  const packagedPythonRuntime = path.join(cocoonRoot, "python_runtime");
  const policyDir = isPackaged
    ? fs.existsSync(packagedPythonRuntime)
      ? packagedPythonRuntime
      : path.join(cocoonRoot, "adapters", "policy")
    : path.join(workspaceRoot, "packages", "policy");
  const pythonAdapterDir = isPackaged
    ? fs.existsSync(packagedPythonRuntime)
      ? packagedPythonRuntime
      : path.join(cocoonRoot, "adapters", "office_python")
    : path.join(workspaceRoot, "packages", "adapters", "office_python");

  const pythonPath = Array.from(
    new Set([policyDir, pythonAdapterDir, process.env.PYTHONPATH ?? ""].filter(Boolean)),
  ).join(path.delimiter);

  const noticePath = fs.existsSync(path.join(cocoonRoot, "NOTICE"))
    ? path.join(cocoonRoot, "NOTICE")
    : path.join(workspaceRoot, "NOTICE");
  const licensePath = fs.existsSync(path.join(cocoonRoot, "LICENSE"))
    ? path.join(cocoonRoot, "LICENSE")
    : path.join(workspaceRoot, "LICENSE");

  return {
    cocoonRoot,
    dataDir: path.resolve(dataDir),
    examplesDir,
    tessdataDir,
    modelsDir,
    manifestPath,
    binDir,
    pythonBin,
    tesseractBin,
    docxCliPath,
    inferenceEntryPath,
    pythonPath,
    noticePath,
    licensePath,
  };
}
