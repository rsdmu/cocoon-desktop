import qrcode from "qrcode-generator";
import {
  newId, type AppState, type AskResult, type AskState, type Bilingual, type ClientKind, type Device, type DiagnosticsInfo,
  type HelloResult, type ModelReadinessStatus, type ModelSetupProgressEvent, type PairingOffer, type Settings, type UpdateStatus,
  type WordStatus,
} from "@cocoon/shared";
import type { CocoonClient } from "../types.js";
import { both } from "./fixtures/make.js";
import * as places from "./fixtures/places.js";
import { OfficeLinks } from "./links.js";
import { refuse } from "./office.js";
import { fixtures } from "./state.js";

const MODEL_BYTES = 4_800_000_000;

/** The gateway played in memory. Nothing leaves the page, and a reload brings everything back. */
export class MockClient extends OfficeLinks implements CocoonClient {
  private wordStatus: WordStatus = { ...places.word };
  private updateStatus: UpdateStatus = places.updates(this.held.ctx);
  private preparing = false;

  hello(_key: string, kind: ClientKind, name: string): Promise<HelloResult> {
    return this.reply(() => ({ token: "mock", device: { ...this.held.app.devices[0], kind, name } }));
  }
  ask(_kind: ClientKind, _name: string): Promise<AskResult> {
    return this.reply(() => ({ id: "ask_1", secret: "mock", code: "7306" }));
  }
  askState(_id: string, _secret: string): Promise<AskState> {
    return this.reply(() => ({ status: "accepted" as const, token: "mock", device: this.held.app.devices[0] }), 1500);
  }
  async state(): Promise<AppState> {
    return structuredClone(this.held.app);
  }

  /* ───────── Devices and Word ───────── */

  private changeDevice(id: string, status: Device["status"]): Device {
    const held = this.held.app.devices.find((one) => one.id === id)
      ?? refuse("not_found", both("This device is not here any more.", "Cet appareil n’est plus ici."));
    const device = { ...held, status };
    this.held.app.devices = this.held.app.devices.flatMap((one) => (one.id !== id ? [one] : status === "revoked" ? [] : [device]));
    this.emit({ type: "device", device });
    return device;
  }
  devices(): Promise<Device[]> {
    return this.reply(() => this.held.app.devices);
  }
  pairPhone(sessionId: string, docId: string | null = null): Promise<PairingOffer> {
    return this.reply(() => {
      const url = `https://192.168.1.24:47612/#k=mock-one-time-key-2758&s=${encodeURIComponent(sessionId)}`;
      const code = qrcode(0, "M");
      code.addData(url);
      code.make();
      const line = Array.from({ length: code.getModuleCount() }, (_, i) => i);
      void this.phoneArrives(sessionId, docId);
      return {
        url, qr: line.map((row) => line.map((col) => code.isDark(row, col))),
        expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(), fingerprint: "7C:1E:40:B9:52:0A:DD:36",
      };
    }, 400);
  }
  endPairing(): Promise<void> {
    return this.reply(() => undefined);
  }
  private async phoneArrives(sessionId: string, docId: string | null): Promise<void> {
    await this.wait(5000);
    if (this.held.app.devices.some((one) => one.status === "waiting")) return;
    const phone = places.devices(this.held.ctx).find((one) => one.kind === "phone")!;
    const device: Device = { ...phone, id: newId("dev"), scope: { ...phone.scope, sessionId, docId } };
    this.held.app.devices.push(device);
    this.emit({ type: "device", device });
  }
  decideDevice(id: string, approved: boolean): Promise<Device> {
    return this.reply(() => this.changeDevice(id, approved ? "connected" : "revoked"));
  }
  revokeDevice(id: string): Promise<void> {
    return this.reply(() => void this.changeDevice(id, "revoked"));
  }
  word(): Promise<WordStatus> {
    return this.reply(() => this.wordStatus);
  }
  installWord(trustCertificate: boolean): Promise<WordStatus> {
    return this.reply(() => (this.wordStatus = { ...places.word, certificate: trustCertificate ? "trusted" : "created", connected: false }), 900);
  }
  removeWord(): Promise<WordStatus> {
    return this.reply(() => (this.wordStatus = { ...this.wordStatus, addinInstalled: false, connected: false, certificate: "missing", manifestPath: null }), 500);
  }

  /* ───────── Settings, the assistant, updates ───────── */

  private keepSettings(values: Partial<Settings>): Settings {
    const settings = { ...this.held.app.settings, ...values };
    this.held.app.settings = settings;
    this.emit({ type: "settings", settings });
    return settings;
  }
  settings(): Promise<Settings> {
    return this.reply(() => this.held.app.settings);
  }
  patchSettings(values: Partial<Settings>): Promise<Settings> {
    return this.reply(() => this.keepSettings(values));
  }
  resetSettings(keys?: string[]): Promise<Settings> {
    return this.reply(() => {
      const first = { ...fixtures(this.locale, "empty").app.settings, onboarded: true };
      return this.keepSettings(keys ? Object.fromEntries(Object.entries(first).filter(([key]) => keys.includes(key))) : first);
    });
  }

  model(): Promise<ModelReadinessStatus> {
    return this.reply(() => this.held.app.model);
  }
  prepareModel(upgrade = false): Promise<void> {
    return this.reply(() => {
      if (!this.preparing) void this.prepare(upgrade ? "upgrade" : "install");
    });
  }
  private async prepare(operation: "install" | "upgrade"): Promise<void> {
    this.preparing = true;
    const tell = (phase: ModelSetupProgressEvent["phase"], part: number, words: Bilingual) => this.emit({
      type: "model", status: this.held.app.model,
      progress: { operation, phase, bytesDownloaded: Math.round(MODEL_BYTES * part), totalBytes: MODEL_BYTES, percent: Math.round(part * 100), messageEn: words.en, messageFr: words.fr },
    });
    tell("checking", 0, both("Looking at this computer", "Vérification de cet ordinateur"));
    for (let done = 0; done <= 25; done += 1) {
      await this.wait(300);
      if (!this.preparing) return;
      tell("downloading", done / 25, both("Downloading the assistant", "Téléchargement de l’assistant"));
    }
    tell("verifying", 1, both("Checking the files", "Vérification des fichiers"));
    await this.wait(900);
    if (!this.preparing) return;
    this.held.app.model = places.model(true);
    this.preparing = false;
    tell("done", 1, both("The assistant is ready", "L’assistant est prêt"));
  }
  cancelModel(): Promise<ModelReadinessStatus> {
    return this.reply(() => {
      this.preparing = false;
      this.emit({ type: "model", status: this.held.app.model, progress: null });
      return this.held.app.model;
    });
  }
  rollbackModel(): Promise<ModelReadinessStatus> {
    return this.model();
  }
  diagnostics(): Promise<DiagnosticsInfo> {
    return this.reply(() => places.diagnostics);
  }
  licences(): Promise<string> {
    return this.reply(() => "Cocoon — Apache-2.0\nReact — MIT\nGeist — SIL OFL 1.1\nqrcode-generator — MIT\n");
  }
  updates(): Promise<UpdateStatus> {
    return this.reply(() => ({ ...this.updateStatus, optIn: this.held.app.settings.updatesOptIn }));
  }
  checkUpdate(_uploadId: string): Promise<UpdateStatus> {
    const available = { version: "0.3.0", sizeBytes: 182_000_000, notes: both("Faster opening of long sheets.", "Ouverture plus rapide des longues feuilles.") };
    return this.reply(() => (this.updateStatus = { ...this.updateStatus, lastCheckedAt: new Date().toISOString(), available }), 700);
  }
  rollbackUpdate(): Promise<UpdateStatus> {
    return this.reply(() => (this.updateStatus = { ...this.updateStatus, currentVersion: "0.1.4", canRollback: false, previousVersion: null }));
  }
}
