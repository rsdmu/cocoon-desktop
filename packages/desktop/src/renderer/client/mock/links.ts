import {
  newId, type Connector, type ConnectorId, type ConnectorItem, type ContentAfter, type FileGrant, type Plugin, type RemovalResult,
} from "@cocoon/shared";
import { both } from "./fixtures/make.js";
import * as places from "./fixtures/places.js";
import { refuse } from "./office.js";
import { OfficeTalk } from "./talking.js";

const ACCOUNT = "nadia.tremblay-roy@saint-aurele.example";

/** What the mock is linked to: files, connections, plugins. */
export class OfficeLinks extends OfficeTalk {
  private addGrant(path: string, kind: "file" | "folder"): FileGrant {
    const grant: FileGrant = { id: newId("gr"), path, kind: kind === "folder" ? "directory" : "file", grantedAt: new Date().toISOString(), readOnly: false };
    this.keepGrants([...this.held.app.grants, grant]);
    return grant;
  }
  private keepGrants(grants: FileGrant[]): void {
    this.held.app.grants = grants;
    this.emit({ type: "grants", grants });
  }
  pick(kind: "file" | "folder"): Promise<{ grants: FileGrant[]; picked: string[] }> {
    return this.reply(() => {
      const file = this.held.ctx.t("Minutes, February.docx", "Procès-verbal, février.docx");
      const { path } = this.addGrant(`/Users/nadia/Documents/${kind === "folder" ? "Conseil" : file}`, kind);
      return { grants: this.held.app.grants, picked: [path] };
    }, 500);
  }
  grantPath(path: string, kind: "file" | "folder"): Promise<FileGrant> {
    return this.reply(() => {
      if (!/^(\/|[A-Z]:\\)/i.test(path)) refuse("not_found", both("There is nothing at this address.", "Il n’y a rien à cette adresse."));
      return this.addGrant(path, kind);
    });
  }
  revokeGrant(id: string): Promise<void> {
    return this.reply(() => this.keepGrants(this.held.app.grants.filter((one) => one.id !== id)));
  }
  removeApp(_content: ContentAfter): Promise<RemovalResult> {
    return this.reply(() => ({ ok: true }));
  }
  reveal(_path: string): Promise<void> {
    return this.reply(() => undefined);
  }

  private connector(id: ConnectorId): Connector {
    return this.held.app.connectors.find((one) => one.id === id)
      ?? refuse("not_found", both("This connection does not exist.", "Cette connexion n’existe pas."));
  }
  private changeConnector(id: ConnectorId, values: Partial<Connector>): Connector {
    const connector = { ...this.connector(id), ...values };
    this.held.app.connectors = this.held.app.connectors.map((one) => (one.id === id ? connector : one));
    this.emit({ type: "connector", connector });
    return connector;
  }
  connectors(): Promise<Connector[]> {
    return this.reply(() => this.held.app.connectors);
  }
  setupConnector(id: ConnectorId, values: Record<string, string>): Promise<Connector> {
    return this.reply(() => {
      const setup = this.connector(id).setup?.map((field) => ({ ...field, filled: field.filled || !!values[field.key] }));
      return this.changeConnector(id, { setup, state: setup?.some((field) => field.required && !field.filled) ? "needs_setup" : "off" });
    });
  }
  connect(id: ConnectorId): Promise<Connector> {
    return this.reply(() => {
      if (id === "browser") return this.changeConnector(id, { state: "on", error: undefined });
      const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
      const signIn = id === "microsoft_365"
        ? { url: "https://microsoft.com/devicelogin", code: "HK4T-9QWP", expiresAt: inMinutes(15) }
        : { url: "https://accounts.google.com/", expiresAt: inMinutes(5) };
      void this.wait(4000).then(() => {
        if (this.connector(id).signIn === signIn) this.changeConnector(id, { state: "on", signIn: undefined, account: ACCOUNT });
      });
      return this.changeConnector(id, { state: "signing_in", signIn, error: undefined });
    });
  }
  cancelConnect(id: ConnectorId): Promise<Connector> {
    return this.reply(() => this.changeConnector(id, { state: "off", signIn: undefined }));
  }
  disconnect(id: ConnectorId): Promise<Connector> {
    return this.reply(() => this.changeConnector(id, { state: "off", signIn: undefined, account: undefined, lastUsedAt: undefined }));
  }
  patchConnector(id: ConnectorId, values: { readOnly?: boolean; capabilities?: Record<string, boolean> }): Promise<Connector> {
    return this.reply(() => {
      const held = this.connector(id);
      const capabilities = held.capabilities.map((one) => ({ ...one, enabled: values.capabilities?.[one.id] ?? one.enabled }));
      return this.changeConnector(id, { readOnly: values.readOnly ?? held.readOnly, capabilities });
    });
  }
  connectorItems(id: ConnectorId, query: string, kind?: string): Promise<ConnectorItem[]> {
    return this.reply(() => {
      if (this.connector(id).state !== "on") refuse("connector_off", both("This connection is off.", "Cette connexion est désactivée."));
      const wanted = query.trim().toLowerCase();
      return places.connectorItems(this.held.ctx).filter((one) =>
        one.connectorId === id && (!kind || one.kind === kind) && `${one.title} ${one.subtitle}`.toLowerCase().includes(wanted));
    }, 350);
  }

  private plugin(id: string): Plugin {
    return this.held.app.plugins.find((one) => one.id === id)
      ?? refuse("not_found", both("This plugin is not here any more.", "Ce module n’est plus ici."));
  }
  private changePlugin(id: string, values: Partial<Plugin>): Plugin {
    const plugin = { ...this.plugin(id), ...values };
    this.held.app.plugins = this.held.app.plugins.map((one) => (one.id === id ? plugin : one));
    this.emit({ type: "plugin", plugin });
    return plugin;
  }
  plugins(): Promise<Plugin[]> {
    return this.reply(() => this.held.app.plugins);
  }
  installPlugin(_input: { path: string } | { uploadId: string }): Promise<Plugin> {
    return this.reply(() => {
      const from = places.plugins(this.held.ctx).find((one) => one.state === "review")!;
      const id = newId(from.id);
      this.held.app.plugins.push({ ...from, id, manifest: { ...from.manifest, id }, installedAt: new Date().toISOString() });
      return this.changePlugin(id, {});
    }, 700);
  }
  acceptPlugin(id: string): Promise<Plugin> {
    return this.reply(() => this.changePlugin(id, { state: "ready", enabled: true }));
  }
  patchPlugin(id: string, values: { enabled?: boolean; settings?: Record<string, string | boolean>; tools?: Record<string, boolean> }): Promise<Plugin> {
    return this.reply(() => {
      const held = this.plugin(id);
      const settingsValues = { ...held.settingsValues, ...values.settings };
      const tools = held.tools.map((one) => ({ ...one, allowed: values.tools?.[one.name] ?? one.allowed }));
      if (values.enabled === undefined) return this.changePlugin(id, { settingsValues, tools });
      const starting = values.enabled && !!held.manifest.mcpServers;
      if (starting) void this.started(id);
      return this.changePlugin(id, {
        settingsValues, tools, enabled: values.enabled, error: undefined, state: starting ? "starting" : values.enabled ? "ready" : "off",
      });
    });
  }
  private async started(id: string): Promise<void> {
    await this.wait(900);
    if (this.held.app.plugins.some((one) => one.id === id && one.state === "starting")) this.changePlugin(id, { state: "ready" });
  }
  removePlugin(id: string): Promise<void> {
    return this.reply(() => {
      this.held.app.plugins = this.held.app.plugins.filter((one) => one.id !== id);
      this.emit({ type: "plugin_deleted", pluginId: id });
    });
  }
}
