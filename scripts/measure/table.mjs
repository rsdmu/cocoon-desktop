// The table of a measure: by size, task and language, with the bars of the project beside it.
const BARS = { usable: 0.9, usableOfTask: 0.8, preferred: 0.5, firstWords: 10_000, writes: 5 };
const LANGUAGES = { en: "English", fr: "French" };

/** The nearest rank: a value that was measured, never one between two. */
export const at = (values, share) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * share) - 1)];
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const under = (text, missed) => (missed ? `**${text}**` : text);

/** Graded cases only: what nobody has read yet is no pass and no failure. */
function part(rows, passes, bar) {
  const known = rows.filter((row) => passes(row) !== undefined);
  if (!known.length) return "–";
  const share = known.filter(passes).length / known.length;
  return under(`${Math.floor(share * 100)} % of ${known.length}`, share < bar);
}

function line(task, language, rows, bar) {
  const turns = rows.flatMap((row) => row.turns);
  const first = turns.map((turn) => turn.first);
  return [
    task, language, rows.length, part(rows, (row) => row.grade?.usable, bar), part(rows, (row) => row.grade?.preferred === undefined ? undefined : row.grade.preferred >= 0, BARS.preferred),
    `${rows.filter((row) => row.mark.ok).length} of ${rows.length}`, seconds(at(first, 0.5)), under(seconds(at(first, 0.95)), at(first, 0.95) > BARS.firstWords), seconds(at(turns.map((turn) => turn.ms), 0.5)),
  ];
}

const HEAD = ["Task", "Language", "Cases", "Usable", "Preferred or tied", "No fault found by code", "First words, median", "First words, 95 in 100", "Whole answer, median"];
const table = (rows) => [HEAD, HEAD.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");

function section({ name, about, rows }) {
  if (about.skipped) return `## ${name}\n\nNot measured: ${about.skipped}`;
  const { speed, computer } = about;
  const facts = [
    `ready in ${seconds(about.openedMs)}`,
    ...(speed ? [`reads ${speed.reads} tokens a second, writes ${under(speed.writes, speed.writes < BARS.writes)}`] : []),
    ...(rows.some((row) => row.mb) ? [`engine ${Math.max(...rows.map((row) => row.mb))} MB at most`] : []),
    `${computer.processor}, ${computer.gb} GB, ${computer.system}`, `commit ${about.commit}`, about.day,
  ];
  const languages = Object.keys(LANGUAGES).map((id) => [id, rows.filter((row) => row.target === id)]).filter(([, of]) => of.length);
  const lines = [...new Set(rows.map((row) => row.task))].flatMap((task) =>
    languages.map(([id, of]) => [id, of.filter((row) => row.task === task)]).filter(([, of]) => of.length).map(([id, of]) => line(task, LANGUAGES[id], of, BARS.usableOfTask)));
  return `## ${name}\n\n${facts.join(" · ")}\n\n${rows.length ? table([...lines, ...languages.map(([id, of]) => line("All", LANGUAGES[id], of, BARS.usable))]) : "No answer yet."}`;
}

export const tableOf = (runs) => `# Measured

Bold is under the bar: usable ${BARS.usable * 100} % for a language and ${BARS.usableOfTask * 100} % for a task, preferred or tied ${BARS.preferred * 100} %, first words ${BARS.firstWords / 1000} s, ${BARS.writes} tokens a second. « Usable » and « preferred » come from people who read the answers without knowing whose they are. What code finds is no grade: it sees a figure lost or invented, the wrong language, an answer that did not come.

${runs.map(section).join("\n\n")}
`;
