import { parseJson, text } from "../http.js";
import { refreshTokens, revokeToken, startLoopback } from "../oauth.js";
import type { Auth, CapabilitySpec, Provider, SetupField } from "../types.js";
import { googleCalendar } from "./calendar.js";
import { addToDrive, googleDrive } from "./drive.js";
import { GOOGLE, type GoogleEndpoints } from "./endpoints.js";
import { googleMail, sendGoogleMail } from "./mail.js";

const SCOPE = "https://www.googleapis.com/auth/";

const CAPABILITIES: CapabilitySpec[] = [
  { id: "read_mail", access: "read", kind: "email", scope: `${SCOPE}gmail.readonly`, label: { en: "Read emails", fr: "Lire les courriels" } },
  { id: "read_files", access: "read", kind: "file", scope: `${SCOPE}drive.readonly`, label: { en: "Read files", fr: "Lire les fichiers" } },
  { id: "read_calendar", access: "read", kind: "event", scope: `${SCOPE}calendar.readonly`, label: { en: "Read the calendar", fr: "Lire l’agenda" } },
  { id: "send_mail", access: "write", action: "send_email", scope: `${SCOPE}gmail.send`, label: { en: "Send emails", fr: "Envoyer des courriels" } },
  { id: "upload_file", access: "write", action: "upload_file", scope: `${SCOPE}drive.file`, label: { en: "Add files to Drive", fr: "Ajouter des fichiers dans Drive" } },
];

const SETUP: SetupField[] = [
  {
    key: "clientId",
    secret: false,
    required: true,
    pattern: /^[A-Za-z0-9-]{8,120}\.apps\.googleusercontent\.com$/,
    label: { en: "Client ID", fr: "ID client" },
    help: {
      en: "In Google Cloud Console, open “APIs & Services”, then “Credentials”. Create an OAuth client of type “Desktop app” and copy its client ID. It ends with .apps.googleusercontent.com. At work, your administrator creates it in your organization’s project, for internal use, and gives it to you.",
      fr: "Dans Google Cloud Console, ouvrez «\u202fAPI et services\u202f», puis «\u202fIdentifiants\u202f». Créez un client OAuth de type «\u202fApplication de bureau\u202f» et copiez son ID client. Il se termine par .apps.googleusercontent.com. Au travail, votre administrateur le crée dans le projet de votre organisation, pour un usage interne, et vous le donne.",
    },
  },
  {
    key: "clientSecret",
    secret: true,
    required: true,
    pattern: /^[A-Za-z0-9_-]{10,200}$/,
    label: { en: "Client secret", fr: "Code secret du client" },
    help: {
      en: "Beside the client ID, on the same page.",
      fr: "À côté de l’ID client, sur la même page.",
    },
  },
];

const googleAuth = (at: GoogleEndpoints): Auth => ({
  baseScopes: ["openid", "email"],
  opensPage: true,
  start: (context, scopes) =>
    startLoopback({ context, scopes, authUrl: at.auth, tokenUrl: at.token, clientId: context.setup.clientId, clientSecret: context.setup.clientSecret }),
  refresh: (context, tokens) =>
    refreshTokens({ context, tokens, tokenUrl: at.token, fields: { client_id: context.setup.clientId, client_secret: context.setup.clientSecret } }),
  whoIs: async (call) => text(parseJson(await call(at.userinfo)).email),
  revoke: async (context, tokens) =>
    (await revokeToken(context, at.revoke, tokens.refreshToken ?? tokens.accessToken))
      ? null
      : {
          en: "Google did not confirm. Remove the access in your Google account, under “Security”.",
          fr: "Google n’a pas confirmé. Retirez l’accès dans votre compte Google, sous « Sécurité ».",
        },
});

export function createGoogle(overrides: Partial<GoogleEndpoints> = {}): Provider {
  const at = { ...GOOGLE, ...overrides };
  return {
    id: "google_workspace",
    name: "Google Workspace",
    description: {
      en: "Email, files and calendar",
      fr: "Courriels, fichiers et agenda",
    },
    endpoints: Object.values(at),
    fileHosts: [],
    capabilities: CAPABILITIES,
    setup: SETUP,
    auth: googleAuth(at),
    sources: { email: googleMail(at), file: googleDrive(at), event: googleCalendar(at) },
    sendMail: (call, mail) => sendGoogleMail(at, call, mail),
    uploadFile: (call, file) => addToDrive(at, call, file),
  };
}
