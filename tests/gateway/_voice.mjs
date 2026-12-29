// A program in place of the model of the voice: it wants its key, and answers how many bytes of sound it was given.
// Run with a folder, this file makes there what Cocoon needs to find it, and says where the manifest is.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(import.meta.url);

/** `root` holds the manifest, the two files to download and the notes of the program: a line for each start. */
export function makeVoice(root, change = (manifest) => manifest) {
  fs.mkdirSync(root, { recursive: true });
  const notes = path.join(root, "notes");
  const file = (role, name, words) => {
    fs.writeFileSync(path.join(root, name), words);
    return { role, filename: name, url: pathToFileURL(path.join(root, name)).href, sizeBytes: Buffer.byteLength(words), sha256: crypto.createHash("sha256").update(words).digest("hex") };
  };
  const manifest = {
    id: "stand-in", repo: "none", revision: "1", quantization: "none", program: process.execPath, keyName: "VOICE_KEY", meetings: true, args: [here, "-m", "{model}", "--notes", notes],
    files: [file("model", "voice.gguf", "GGUF voice"), file("mmproj", "ears.gguf", "GGUF ears")],
  };
  const manifestPath = path.join(root, "voice.json");
  fs.writeFileSync(manifestPath, JSON.stringify(change(manifest)));
  return { manifestPath, notes };
}

function listen() {
  const at = (name) => process.argv[process.argv.indexOf(name) + 1];
  const notes = at("--notes");
  fs.appendFileSync(notes, `start ${process.pid} ${fs.readFileSync(at("-m"), "utf8")}\n`);
  http.createServer(async (req, res) => {
    if (req.url === "/health") return res.end("{}");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (req.headers.authorization !== `Bearer ${process.env.VOICE_KEY}`) return res.writeHead(401).end("{}");
    if (fs.existsSync(`${notes}.fall`)) {
      fs.rmSync(`${notes}.fall`);
      process.exit(1);
    }
    if (fs.existsSync(`${notes}.refuse`)) return res.writeHead(500).end(JSON.stringify({ text: "refused" }));
    // What a test wants to be said: a line for each piece of sound.
    const [said, ...later] = fs.existsSync(`${notes}.says`) ? fs.readFileSync(`${notes}.says`, "utf8").split("\n") : [];
    if (said) {
      fs.writeFileSync(`${notes}.says`, later.join("\n"));
      return res.end(JSON.stringify({ text: said }));
    }
    const body = Buffer.concat(chunks);
    const bytes = body.readUInt32LE(body.indexOf("RIFF") + 40);
    return res.end(JSON.stringify({ text: `heard ${bytes}${body.includes('name="response_format"') ? "" : ", no format"}` }));
  }).listen(Number(at("--port")), at("--host"));
}

if (process.argv.includes("--port")) listen();
else if (process.argv[1] === here && process.argv[2]) process.stdout.write(makeVoice(process.argv[2]).manifestPath);
