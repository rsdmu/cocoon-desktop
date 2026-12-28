// The table of a measure: by size, task and language, with the bars of the project beside it.
const BARS = { usable: 0.9, usableOfTask: 0.8, preferred: 0.5, firstWords: 10_000, writes: 5 };
const LANGUAGES = { en: "English", fr: "French" };

/** The nearest rank: a value that was measured, never one between two. */
export const at = (values, share) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * share) - 1)];
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
const under = (text, missed) => (missed ? `**${text}**` : text);

/** What nobody has read yet is no pass and no failure. An answer that did not come is a failure: there is nothing to read. */
function part(rows, passes, bar) {
  if (rows.every((row) => passes(row) === undefined)) return "–";
  const known = rows.filter((row) => passes(row) !== undefined || row.mark.runtime === "fail");
  const good = known.filter((row) => passes(row) && row.mark.runtime !== "fail").length;
  return under(`${Math.floor((100 * good) / known.length)} % of ${known.length}`, good < bar * known.length);
}

/** Without a value: the words that say so, in bold. */
const time = (ms, limit = Infinity) => (Number.isFinite(ms) ? under(seconds(ms), ms > limit) : under("none", true));

function line(task, language, rows, bar) {
  const turns = rows.flatMap((row) => row.turns);
  const came = turns.filter((turn) => turn.first !== null).map((turn) => turn.first);
  // Without any useful word one waits for ever: that is over every limit.
  const waited = turns.map((turn) => turn.first ?? Infinity);
  return [
    task, language, rows.length, part(rows, (row) => row.grade?.usable, bar), part(rows, (row) => row.grade?.preferred === undefined ? undefined : row.grade.preferred >= 0, BARS.preferred),
    `${rows.filter((row) => row.mark.ok).length} of ${rows.length}`, time(at(came, 0.5)), time(at(waited, 0.95), BARS.firstWords), time(at(turns.filter((turn) => turn.status === "done").map((turn) => turn.ms), 0.5)),
  ];
}

const HEAD = ["Task", "Language", "Cases", "Usable", "Preferred or tied", "No fault found by code", "First words, median", "First words, 95 in 100", "Whole answer, median"];
const table = (rows) => [HEAD, HEAD.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");

function section({ name, about, rows }) {
  if (about.skipped) return `## ${name}\n\nNot measured: ${about.skipped}`;
  const { speed, of } = about;
  const facts = [
    `ready in ${seconds(about.openedMs)}`,
    ...(speed ? [`reads ${speed.reads} tokens a second, writes ${under(speed.writes, speed.writes < BARS.writes)}`] : []),
    ...(rows.some((row) => row.mb) ? [`engine ${Math.max(...rows.map((row) => row.mb))} MB at most`] : []),
    of.computer, `model ${of.model}`, `training ${of.training}`, `commit ${of.commit}`, about.day,
  ];
  const languages = Object.keys(LANGUAGES).map((id) => [id, rows.filter((row) => row.target === id)]).filter(([, its]) => its.length);
  const lines = [...new Set(rows.map((row) => row.task))].flatMap((task) =>
    languages.map(([id, its]) => [id, its.filter((row) => row.task === task)]).filter(([, its]) => its.length).map(([id, its]) => line(task, LANGUAGES[id], its, BARS.usableOfTask)));
  return `## ${name}\n\n${facts.join(" · ")}\n\n${rows.length ? table([...lines, ...languages.map(([id, its]) => line("All", LANGUAGES[id], its, BARS.usable))]) : "No answer yet."}`;
}

export const tableOf = (runs) => `# Measured

Bold is under the bar: usable ${BARS.usable * 100} % for a language and ${BARS.usableOfTask * 100} % for a task, preferred or tied ${BARS.preferred * 100} %, first words ${BARS.firstWords / 1000} s, ${BARS.writes} tokens a second. « Usable » and « preferred » come from people who read the answers without knowing whose they are. What code finds is no grade: it sees a figure lost or invented, the wrong language, an answer that did not come.

${runs.map(section).join("\n\n")}
`;
