export interface GoogleEndpoints {
  auth: string;
  token: string;
  revoke: string;
  userinfo: string;
  gmail: string;
  drive: string;
  upload: string;
  calendar: string;
}

export const GOOGLE: GoogleEndpoints = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  revoke: "https://oauth2.googleapis.com/revoke",
  userinfo: "https://openidconnect.googleapis.com/v1/userinfo",
  gmail: "https://gmail.googleapis.com/gmail/v1",
  drive: "https://www.googleapis.com/drive/v3",
  upload: "https://www.googleapis.com/upload/drive/v3",
  calendar: "https://www.googleapis.com/calendar/v3",
};
