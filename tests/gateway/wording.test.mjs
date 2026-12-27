// With a letter or an email open, what can only be about its words changes it, on every model.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { p, saying, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { changesWording } = await load("gateway/engine/wording.js");
const { editShape } = await load("gateway/engine/intent.js");
const OPEN = "Hello Rosa,\n\nThe potluck is on Sunday in the blue hall. Bring a dish for six.\n\nThe door code is 4410.\n\nBest regards,\n\nLéo";
const none = (texts) => assert.deepEqual(texts.filter((text) => changesWording(text, OPEN)), []);
const every = (texts) => assert.deepEqual(texts.filter((text) => !changesWording(text, OPEN)), []);

describe("an order about the words of the open text", () => {
  it("is known by its verb, in both languages, with the politeness around it", () => {
    every(["Mention that the hall is heated", "Could you mention the coat rack too?", "say we are sorry for the short notice", "Tell her the bus stops in front", "remind them to bring a chair", "Ask him for his recipe", "Thank her for the plates",
      "Give this a clearer subject", "drop the line about the code", "tone it down", "Hi, please tidy up the greeting", "sign it from the whole committee", "End with a question", "use shorter sentences", "leave out the code", "underline the day", "Apologize for the delay"]);
    every(["Mentionne que la salle est chauffée", "Peux-tu préciser qu’il y a des crochets ?", "Dis-lui que l’autobus arrête en avant", "Demande-leur d’apporter une chaise", "Rappelle-lui le code", "coupe la phrase sur le code", "Signe au nom du comité", "Termine par une question", "Commence en la remerciant", "Tutoie-la", "Donne-lui un meilleur titre", "Souligne le jour"]);
  });
  it("a verb for many things is about the text only when its object is", () => {
    every(["Move the door code to the end", "Split the second paragraph in two", "cut the line about the dish", "Merge these two sentences", "Swap the two lines", "Efface la phrase sur le code", "Déplace le code à la fin", "Sépare-la en deux", "Coupe un peu le texte"]);
    none(["Move the potluck to Saturday in my agenda", "Split the bill between six people", "Drop the kids at school", "Break the hall rental down for me", "Rename the folder", "Merge the two calendars", "Efface le rappel de dimanche", "Déplace le potluck dans mon agenda", "Renomme le fichier", "Coupe de cheveux dimanche", "Coupe du dimanche 2026"]);
  });
  it("may follow a fact when it points at the text or at its reader", () => {
    every(["I hardly know her, sign it with my full name", "My sister writes to her now, tell her that", "Rosa est ma patronne, vouvoie-la", "The part about the dish is heavy, split it in two", "Le bout sur le code est lourd, coupe-le en deux"]);
    none(["I painted the fence, cut the grass and slept", "We are tired, move the potluck is what my sister says"]);
  });
  it("what the text should say, and what it is too much", () => {
    every(["It should mention the coat rack", "The greeting should say good evening", "Le titre devrait dire que c’est gratuit", "It’s too wordy, half of it can go", "It reads a bit stiff", "C’est un peu sec comme ton"]);
    none(["It should be sunny on Sunday", "He should say sorry to me", "It’s too cold for a potluck", "C’est long, attendre le printemps", "This is short notice for me", "La salle devrait finir ses travaux en mai"]);
  });
  it("« this, not that » is a correction when that stands in the text", () => {
    every(["The potluck is on Saturday, not on Sunday", "C’est la salle verte, pas la blue", "The code is 4401 and not 4410", "Bring a dish for eight instead of six"]);
    none(["My brother lives in Laval, not in Longueuil", "I am tired, not sad"]);
  });
  it("a figure of the text that is « now » another one", () => {
    every(["The door code is now 4408", "Le potluck commence maintenant à 17 h", "Finalement, le potluck est dans la salle 2", "Désormais le code est 4408", "Dorénavant, le code sera 4408"]);
    none(["The bus now costs $4", "I now have 3 dishes for the potluck", "J’ai maintenant 3 plats pour le potluck", "It is now 4 o’clock", "The door code is hard now", "Is the door code now 4408?", "The potluck was fun, 12 of us came"]);
  });
  it("a price that goes up or down, a day that moves: said of what the text speaks of", () => {
    const FAIR = "Dear exhibitors,\n\nThe craft fair is on May 9 at 10 a.m. A table is $30 for residents and $45 for others. We ask for a guarantee of $15.\n\nThe tea is at noon.\n\nRegards,\n\nLéo";
    const FOIRE = "Chers exposants,\n\nLa foire est le 9 mai à 10 h. Une table est à 30 $ pour les résidents et à 45 $ pour les autres. Nous demandons une garantie de 15 $.\n\nLe goûter est à midi.\n\nCordialement,\n\nLéo";
    const wrong = (open, texts, wanted) => assert.deepEqual(texts.filter((text) => changesWording(text, open) !== wanted), [], wanted ? "changes" : "changes nothing");
    wrong(FAIR, ["Lower the two prices by 5%", "Raise the guarantee to $20", "Double the guarantee", "Could you bump the guarantee up to $20?", "Postpone the fair by a week", "Push it to 11", "Raise it by $5", "Bring the fair forward to May 2", "Address this to the exhibitors of last year",
      "The fair is postponed to May 16", "The fair has been moved to May 16", "The fair will be on May 16", "Oops, the fair is on May 16", "A table is $35 for residents", "The guarantee is $20", "Tea is at 1 p.m."], true);
    wrong(FOIRE, ["Baisse les deux prix de 5 %", "Monte pas les prix, baisse la garantie à 10 $", "Augmentez la garantie à 20 $", "Peux-tu réduire la garantie à 10 $ ?", "Repousse la foire d’une semaine", "Devance la foire au 2 mai", "Adresse-la aux exposants de l’an dernier", "Dis que la foire est le 16 mai", "Dites qu’il reste des tables", "Indique que le goûter est offert",
      "La foire est remise au 16 mai", "La foire a été déplacée au 16 mai", "La foire aura lieu le 16 mai", "Désolé, la foire est le 16 mai", "Une table coûte 35 $ pour les résidents", "Le goûter est à 13 h"], true);
    // Of something else, of another time, already there, a question, or for the calendar.
    wrong(FAIR, ["Raise my glass", "Double-check the date", "Push the fair to May 16 in my calendar", "Increase my chances", "Postpone my haircut to May 16", "The bus to the fair costs $4", "I paid $60 for a table", "The fair was on May 2", "Last year the fair was on May 2", "If the fair is on May 16, I can come", "Is the fair on May 16?", "Sorry, I am late, 10 minutes", "The fair is on May 9", "The fair was fun, 12 of us came", "My brother’s wedding is on May 16", "It costs $90", "210 residents at $35, tax 15%"], false);
    wrong(FOIRE, ["Reporte la foire au 16 mai dans mon agenda", "Reporte-toi au guide", "Augmente mes chances", "Baisse le volume", "Dis que tu viens", "Dis-moi quand est la foire", "Dis donc, quelle journée", "J’ai payé 60 $ pour une table", "La foire était le 2 mai", "L’an dernier, la foire était le 2 mai", "Si la foire est le 16 mai, je peux venir", "Est-ce que la foire est le 16 mai ?", "La foire est le 9 mai", "Mon loyer est de 900 $"], false);
  });
  it("a fact beside a question is there for the answer; an order beside one is still an order", () => {
    const FAIR = "Hello Léo,\n\nThe craft fair is on May 9 at 10 a.m. A table is $30.\n\nLa foire coûte 15 $.\n\nRegards,\n\nMia";
    const wrong = (texts, wanted) => assert.deepEqual(texts.filter((text) => changesWording(text, FAIR) !== wanted), [], String(wanted));
    wrong(["Will people mind? The craft fair is on May 16.", "The craft fair is on May 16. Who should know?", "A table is now $35. Is that a lot?", "Est-ce que c’est cher ? La foire coûte 20 $.", "La foire coûte 20 $. Qu’en penses-tu ?"], false);
    wrong(["The craft fair is on May 16.", "La foire coûte 20 $.", "Is it cold? Mention that the tent is heated.", "Too many people? Raise the table to $35.", "Tell her the craft fair is on May 16"], true);
  });
  it("a day of the person that the text does not speak of stays theirs", () => {
    const VISIT = "Dear Mr. Wu,\n\nYour visit with the plumber is on Monday at 9 a.m. My inspection comes after.\n\nVotre visite avec le plombier est lundi.\n\nRegards,\n\nNoor";
    const wrong = (texts, wanted) => assert.deepEqual(texts.filter((text) => changesWording(text, VISIT) !== wanted), [], String(wanted));
    wrong(["Postpone my visit with Carla to Friday", "Move my dentist visit to Friday", "Push the visit with my landlord to 3 p.m.", "Reporte ma visite avec Carla à vendredi", "Déplace la visite chez le dentiste à vendredi"], false);
    wrong(["Postpone the visit to Friday", "Move the visit with the plumber to Friday", "Move my inspection to Friday", "Reporte la visite avec le plombier à vendredi", "Reporte la visite à vendredi", "Raise the tone with my landlord", "Drop my inspection with Carla"], true);
  });
  it("a question, a thing to be told, a command, small talk or a refusal changes nothing", () => {
    none(["Tell me who comes", "Remind me what the code is", "Did we mention the hall?", "Dis-moi si c’est clair", "Précise-moi ce que tu veux dire", "What should it say?", "Print it", "Undo that", "Thanks, it reads well", "Coupe pas la phrase sur le code, dis-moi à quoi elle sert", "Save the file", "Say something funny", "What a day, my car broke down", "Ask me later"]);
  });
  it("changes the email on a model that cannot tell, and leaves the others as they were", async () => {
    const content = { kind: "email", email: { to: [], cc: [], subject: "Potluck", blocks: OPEN.split("\n\n").map((text, i) => p(`b${i + 1}`, text)) } };
    const box = setup({ model: saying("The hall is heated.") });
    const { id } = box.start(content);
    await box.ask("Mention that the hall is heated", { docId: id });
    const [{ op }] = box.docs.changeSets(id).at(-1).changes;
    assert.deepEqual([op.op, op.afterId, op.block.runs], ["insert_block", "b3", [{ text: "The hall is heated." }]]);
    // The same words beside a sheet, or with a shortcut, are read as before.
    const other = setup({ model: saying("It is heated.") });
    other.start({ kind: "sheet", sheets: [{ id: "s", name: "Sheet1", rows: [[{ value: "Hall" }]], charts: [] }] });
    assert.equal((await other.ask("Mention that the hall is heated")).text, "It is heated.");
    const asked = setup({ model: saying("It is heated.") });
    asked.start(content);
    assert.equal((await asked.ask("Mention that the hall is heated", { shortcut: "documents" })).text, "It is heated.");
  });
  it("one thing more is written alone, and a thing for another is not", () => {
    for (const text of ["Mention the coat rack", "Tell her the bus stops in front", "say that parking is free", "Dis-lui que c’est gratuit", "Rajoute le code", "End by asking who comes", "Termine en demandant qui vient"]) assert.equal(editShape(text), "insert", text);
    for (const text of ["Mention Saturday instead of Sunday", "Remove any mention of the code", "say it in fewer lines", "Dis-lui samedi, pas dimanche", "End with Cheers"]) assert.equal(editShape(text), "points", text);
  });
});
