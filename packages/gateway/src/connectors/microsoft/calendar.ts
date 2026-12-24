import type { ConnectorItem } from "@cocoon/shared";
import { parseJson, record, records, text } from "../http.js";
import { safeId, type Call, type Source } from "../types.js";
import { bodyWords, person, query } from "./graph.js";

const DAY = 86_400_000;
/** Graph gives times in UTC without saying it. */
const utc = (value: unknown): string => {
  const time = text(record(value).dateTime);
  return time ? `${time.slice(0, 19)}Z` : "";
};

export function outlookCalendar(graph: string): Source {
  return {
    async search(call: Call, words: string, limit: number): Promise<ConnectorItem[]> {
      const now = Date.now();
      const found = parseJson(
        await call(
          `${graph}/me/calendarView?${query({
            startDateTime: new Date(now - (words ? 90 : 1) * DAY).toISOString(),
            endDateTime: new Date(now + (words ? 365 : 60) * DAY).toISOString(),
            $orderby: "start/dateTime",
            $top: words ? "500" : String(limit),
            $select: "id,subject,start,location,organizer,bodyPreview",
          })}`,
          { headers: { prefer: 'outlook.timezone="UTC"' } },
        ),
      );
      // The calendar has no search by words: Cocoon looks through what came.
      const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
      return records(found.value)
        .filter((one) => {
          const where = [text(one.subject), text(record(one.location).displayName), person(one.organizer), text(one.bodyPreview)].join(" ").toLowerCase();
          return wanted.every((word) => where.includes(word));
        })
        .slice(0, limit)
        .map((one) => ({
          id: `event:${text(one.id)}`,
          connectorId: "microsoft_365",
          kind: "event",
          title: text(one.subject) || "—",
          subtitle: text(record(one.location).displayName) || person(one.organizer),
          date: utc(one.start) || undefined,
        }));
    },

    async read(call, id) {
      const event = parseJson(
        await call(`${graph}/me/events/${safeId(id)}?$select=subject,start,end,location,attendees,body`, {
          headers: { prefer: 'outlook.timezone="UTC", outlook.body-content-type="text"' },
        }),
      );
      const guests = records(event.attendees).map(person).join(", ");
      const lines = [text(event.subject), `${utc(event.start)} – ${utc(event.end)}`, text(record(event.location).displayName), guests, bodyWords(event.body)];
      return { title: text(event.subject) || "—", location: utc(event.start), text: lines.filter(Boolean).join("\n") };
    },
  };
}
