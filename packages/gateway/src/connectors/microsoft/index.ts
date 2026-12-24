import { parseJson, text } from "../http.js";
import { refreshTokens, startDeviceCode } from "../oauth.js";
import type { Auth, CapabilitySpec, Provider, SetupField } from "../types.js";
import { outlookCalendar } from "./calendar.js";
import { addToOneDrive, oneDrive } from "./drive.js";
import { outlookMail, sendOutlookMail } from "./mail.js";

export interface MicrosoftEndpoints {
  login: string;
  graph: string;
}

const MICROSOFT: MicrosoftEndpoints = {
  login: "https://login.microsoftonline.com",
  graph: "https://graph.microsoft.com/v1.0",
};

/** Where Microsoft keeps the content of files: Graph answers with a redirect to one of them. */
const FILE_HOSTS = ["*.sharepoint.com", "*.1drv.com", "*.microsoftpersonalcontent.com"];

const CAPABILITIES: CapabilitySpec[] = [
  { id: "read_mail", access: "read", kind: "email", scope: "Mail.Read", coveredBy: ["Mail.ReadWrite"], label: { en: "Read emails", fr: "Lire les courriels" } },
  { id: "read_files", access: "read", kind: "file", scope: "Files.Read", coveredBy: ["Files.ReadWrite", "Files.Read.All", "Files.ReadWrite.All"], label: { en: "Read files", fr: "Lire les fichiers" } },
  { id: "read_calendar", access: "read", kind: "event", scope: "Calendars.Read", coveredBy: ["Calendars.ReadWrite"], label: { en: "Read the calendar", fr: "Lire l’agenda" } },
  { id: "send_mail", access: "write", action: "send_email", scope: "Mail.Send", label: { en: "Send emails", fr: "Envoyer des courriels" } },
  { id: "upload_file", access: "write", action: "upload_file", scope: "Files.ReadWrite", coveredBy: ["Files.ReadWrite.All"], label: { en: "Add files to OneDrive", fr: "Ajouter des fichiers dans OneDrive" } },
];

const SETUP: SetupField[] = [
  {
    key: "clientId",
    secret: false,
    required: true,
    pattern: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
    label: { en: "Application (client) ID", fr: "ID d’application (client)" },
    help: {
      en: "In the Microsoft Entra admin centre, open “App registrations”, then your application. The ID is on its “Overview” page. Under “Authentication”, allow public client flows. At work, your administrator registers the application, approves its permissions and gives you this ID.",
      fr: "Dans le centre d’administration Microsoft Entra, ouvrez «\u202fInscriptions d’applications\u202f», puis votre application. L’ID est sur sa page «\u202fVue d’ensemble\u202f». Sous «\u202fAuthentification\u202f», autorisez les flux de clients publics. Au travail, votre administrateur inscrit l’application, approuve ses autorisations et vous donne cet ID.",
    },
  },
  {
    key: "tenant",
    secret: false,
    required: false,
    pattern: /^(common|organizations|consumers|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[a-z0-9-]+(\.[a-z0-9-]+)+)$/i,
    label: { en: "Directory (tenant) ID", fr: "ID de l’annuaire (locataire)" },
    help: {
      en: "On the same page. Empty: any Microsoft account.",
      fr: "Sur la même page. Vide : tout compte Microsoft.",
    },
  },
];

/** The person types a code on this page: it must be one of Microsoft. */
const isSignInPage = (login: string) => (url: URL): boolean =>
  url.origin === new URL(login).origin ||
  (url.protocol === "https:" && (url.hostname === "microsoft.com" || url.hostname.endsWith(".microsoft.com")));

/** A public client: it has no secret, and Microsoft gives it no way to close its own access. */
function microsoftAuth(at: MicrosoftEndpoints): Auth {
  const base = (setup: Record<string, string>): string => `${at.login}/${encodeURIComponent(setup.tenant || "common")}/oauth2/v2.0`;
  return {
    baseScopes: ["User.Read", "offline_access"],
    opensPage: false,
    start: (context, scopes) =>
      startDeviceCode({ context, scopes, base: base(context.setup), clientId: context.setup.clientId, isSignInPage: isSignInPage(at.login) }),
    refresh: (context, tokens) =>
      refreshTokens({ context, tokens, tokenUrl: `${base(context.setup)}/token`, fields: { client_id: context.setup.clientId } }),
    async whoIs(call) {
      const me = parseJson(await call(`${at.graph}/me?$select=mail,userPrincipalName`));
      return text(me.mail) || text(me.userPrincipalName);
    },
  };
}

export function createMicrosoft(overrides: Partial<MicrosoftEndpoints> = {}): Provider {
  const at = { ...MICROSOFT, ...overrides };
  return {
    id: "microsoft_365",
    name: "Microsoft 365",
    description: {
      en: "Email, files and calendar",
      fr: "Courriels, fichiers et agenda",
    },
    endpoints: Object.values(at),
    fileHosts: FILE_HOSTS,
    capabilities: CAPABILITIES,
    setup: SETUP,
    auth: microsoftAuth(at),
    sources: { email: outlookMail(at.graph), file: oneDrive(at.graph), event: outlookCalendar(at.graph) },
    sendMail: (call, mail) => sendOutlookMail(at.graph, call, mail),
    uploadFile: (call, file) => addToOneDrive(at.graph, call, file),
  };
}
