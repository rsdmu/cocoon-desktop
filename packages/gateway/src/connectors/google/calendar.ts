import type { ConnectorItem } from "@cocoon/shared";
import { htmlToText } from "../html.js";
import { parseJson, record, records, text } from "../http.js";
import { safeId, type Call, type Source } from "../types.js";
import type { GoogleEndpoints } from "./endpoints.js";

const DAY = 86_400_000;
const eventTime = (value: unknown): string => text(record(value).dateTime) || text(record(value).date);

const query = (values: Record<string, string>): string => new URLSearchParams(values).toString();

export function googleCalendar(at: GoogleEndpoints): Source {
  return {
    async search(call: Call, words: string, limit: number): Promise<ConnectorItem[]> {
      const now = Date.now();
      const found = parseJson(
        await call(
          `${at.calendar}/calendars/primary/events?${query({
            singleEvents: "true",
            orderBy: "startTime",
            maxResults: String(limit),
            timeMin: new Date(now - (words ? 90 : 1) * DAY).toISOString(),
            timeMax: new Date(now + (words ? 365 : 60) * DAY).toISOString(),
            ...(words ? { q: words } : {}),
          })}`,
        ),
      );
      return records(found.items).map((one) => ({
        id: `event:${text(one.id)}`,
        connectorId: "google_workspace",
        kind: "event",
        title: text(one.summary) || "—",
        subtitle: text(one.location) || text(record(one.organizer).email),
        date: eventTime(one.start) || undefined,
      }));
    },

    async read(call, id) {
      const event = parseJson(await call(`${at.calendar}/calendars/primary/events/${safeId(id)}`));
      const guests = records(event.attendees).map((one) => text(one.email)).join(", ");
      const lines = [text(event.summary), `${eventTime(event.start)} – ${eventTime(event.end)}`, text(event.location), guests, htmlToText(text(event.description)).text];
      return { title: text(event.summary) || "—", location: eventTime(event.start), text: lines.filter(Boolean).join("\n") };
    },
  };
}
