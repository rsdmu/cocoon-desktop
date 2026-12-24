import { useEffect, useReducer, useState } from "react";
import type { LocaleCode } from "@cocoon/shared";
import { MockClient } from "../../client/mock/client.js";
import { Button } from "@cocoon/kit";
import { createFakeWord, p, t, type FakeChar, type FakeItem } from "../../word/testing/fakeWord.js";
import { memorySession } from "../../word/testing/tools.js";
import { WordApp } from "../../word/WordApp.js";
import "./word.css";

/** ?case=missing | outside | old | closed | refused | code, else the whole way in. */
const query = new URLSearchParams(location.search);
const locale: LocaleCode = query.get("lang") === "fr" ? "fr" : "en";
const step = query.get("case") ?? "";
const bullet = { list: { level: 0, listString: "•" } };

const DOCUMENT: Record<LocaleCode, () => FakeItem[]> = {
  en: () => [
    p("Notice of work in the lobby", "Heading1"),
    p("Dear tenants, we are writing to inform you that work will take place in the lobby from March 3 to March 14.", "Normal", { bold: "March 3" }),
    p("What changes", "Heading2"),
    p("Use the side door on Cartier Street.", "ListBullet", bullet),
    p("The elevator stops from noon to 1 p.m.", "ListBullet", bullet),
    t([["Week", "Work"], ["March 3", "Floor"], ["March 10", "Paint"]]),
    p("Thank you for your patience."),
  ],
  fr: () => [
    p("Avis de travaux dans le hall", "Heading1"),
    p("Chers locataires, nous vous écrivons afin de vous informer que des travaux auront lieu dans le hall du 3 au 14 mars.", "Normal", { bold: "3 au 14 mars" }),
    p("Ce qui change", "Heading2"),
    p("Utilisez la porte de côté, rue Cartier.", "ListBullet", bullet),
    p("L’ascenseur s’arrête de midi à 13 h.", "ListBullet", bullet),
    t([["Semaine", "Travaux"], ["3 mars", "Plancher"], ["10 mars", "Peinture"]]),
    p("Merci de votre patience."),
  ],
};

const fake = createFakeWord(DOCUMENT[locale](), {
  language: locale === "fr" ? "fr-CA" : "en-CA",
  dark: query.get("theme") === "dark",
  url: locale === "fr" ? "Avis%20de%20travaux.docx" : "Notice%20of%20work.docx",
  ...(step === "outside" ? { host: null } : {}),
  ...(step === "old" ? { api: "1.2" as const } : {}),
});
if (step !== "missing") Object.assign(window, { Office: fake.office, Word: fake.word });

const mock = new MockClient(locale, step === "closed" ? "offline" : "full", { theme: "system" });
if (step === "refused") mock.askState = async () => ({ status: "refused" });
if (step === "code") mock.askState = async () => ({ status: "waiting" });
const connect = () => mock;

/** Nothing is kept: each load goes through the code again. */
const session = memorySession();

function Letters({ chars }: { chars: FakeChar[] }) {
  return chars.map((one, i) => {
    const Tag = one.mark ?? "span";
    return <Tag key={i} style={{ fontWeight: one.bold ? 500 : undefined, fontStyle: one.italic ? "italic" : undefined }}>{one.c}</Tag>;
  });
}

function Paper() {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => fake.subscribe(again), []);
  // Words chosen with the mouse stand for their whole paragraph; a press alone puts the cursor there.
  const pick = (item: FakeItem) => fake.choose({ chars: item.kind === "p" && window.getSelection()?.toString() ? item.chars : [], items: [item] });
  return (
    <div className="wd-dev-page">
      <Button onPress={fake.undo}>Undo in Word</Button>
      <article className="wd-dev-sheet">
        {fake.doc.items.map((item) =>
          item.kind === "p" ? (
            <p key={item.id} data-style={item.style} onMouseUp={() => pick(item)}>{item.list && `${item.list.listString} `}<Letters chars={item.chars} /></p>
          ) : (
            <table key={item.id} onMouseUp={() => pick(item)}>
              <tbody>{item.values.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{cell}</td>)}</tr>)}</tbody>
            </table>
          ),
        )}
      </article>
    </div>
  );
}

export default function WordArea() {
  const [round, setRound] = useState(0);
  return (
    <div className="wd-dev">
      <Paper />
      <div><WordApp key={round} connect={connect} session={session} reload={() => setRound(round + 1)} /></div>
    </div>
  );
}
