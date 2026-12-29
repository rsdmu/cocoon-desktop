// What Cocoon may keep by itself: the person's own sentence, of a few harmless shapes, or nothing.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { factIn, lineOf, mayStayByItself } = await load("gateway/memory/facts.js");
const kept = (sentence) => mayStayByItself(lineOf(sentence));

describe("a sentence that may be kept without being asked", () => {
  it("is a time that comes back, who somebody is, where one works, or how to write", () => {
    for (const one of [
      "Choir is on Wednesdays at 7 pm.", "Our choir meets every Wednesday at 7:30 p.m.", "The office closes at 4", "The library opens at 9 on weekdays.", "The team meeting is on Mondays at 10", "By the way, the shop is closed on Sundays.",
      "La chorale est le mercredi à 19 h", "Le bureau ferme à 16 h 30 le vendredi.", "Le magasin est fermé le dimanche", "Notre réunion d’équipe a lieu tous les lundis à 9 h",
      "My landlord is Paul Roy", "Paul Roy is my landlord.", "My sister is called Ana", "Mon propriétaire est Paul Roy", "Ma sœur s’appelle Ana Côté.",
      "I work at the library", "We work for Atelier Nord", "Je travaille à la bibliothèque municipale", "Always use metric units", "Never use exclamation marks in my emails", "Signe toujours mes lettres avec mon prénom",
    ]) assert.equal(kept(one), true, one);
  });

  it("is the person's own words, without what introduces them", () => {
    assert.equal(lineOf("by the way, the office closes at 4 p.m."), "The office closes at 4 p.m.");
    assert.equal(lineOf("Please note that my landlord is Paul Roy."), "My landlord is Paul Roy");
    assert.equal(lineOf("Au fait, le bureau ferme à 16 h."), "Le bureau ferme à 16 h");
  });

  it("is none that is private, or that would tell when a home is empty or how it opens", () => {
    for (const one of [
      "My recovery group meets on Tuesdays at 7", "Dialysis is on Mondays at 8", "Mass is on Sundays at 10", "The support group is on Thursdays", "My court date is on Mondays", "The kids are at their father’s every Friday", "The house is empty on Wednesdays", "I work at night", "I work nights at the hospital", "We are away every weekend",
      "My therapist is Ana Roy", "My lawyer is Paul Roy", "My doctor is Dr Gagnon", "I work at the women’s shelter", "The side gate: 5520", "To unlock the shed use 8842", "The key is under the pot", "I owe my brother 4,000 $", "My daughter is home alone on Tuesdays until 6",
      "Mon groupe de soutien se réunit le mardi", "La messe est le dimanche à 10 h", "La dialyse est le lundi à 8 h", "Les enfants sont chez leur père le vendredi", "La maison est vide le mercredi", "Je travaille de nuit", "Mon avocate est Ana Roy", "La clé est sous le pot",
    ]) assert.equal(kept(one), false, one);
  });

  it("is none that is a part of the truth, a request, or of one day", () => {
    for (const one of [
      "Choir is not on Wednesdays any more", "Choir is not on Wednesdays", "If we move, the office closes at 5", "This week choir is on Thursdays", "Choir was on Wednesdays", "Choir is on Wednesday", "The team meeting is Tuesday at 3", "Choir is on Wednesdays except in July", "Choir may be on Wednesdays", "The office will close at 4 on Fridays", "The office closes at 4 today",
      "Ana’s sister lives in Laval", "Choir is on Wednesdays at 7 at Rosa’s house with the new pianist", "My landlord is away", "My landlord is a kind man", "My sister is in Laval", "I work at it every day", "Keep it short this time", "Is choir on Wednesdays?", "The office closes at 4: tell them", "“The office closes at 4”",
      "La chorale n’est plus le mercredi", "La réunion d’équipe est mardi à 15 h", "Le bureau ferme à 16 h le mercredi 14", "Cette semaine, la chorale est le jeudi", "Le bureau fermait à 16 h", "Mon propriétaire est en vacances", "Je pense que le bureau ferme à 16 h",
    ]) assert.equal(kept(one), false, one);
  });

  it("says the same whatever the words around it", () => {
    const says = (line) => { const { about, says: what } = factIn(line); return [about, ...what]; };
    assert.deepEqual(says("Choir is on Wednesdays at 7 pm"), says("Our choir meets every Wednesday at 19:00"));
    assert.deepEqual(says("Paul Roy is my landlord"), says("My landlord is Paul Roy"));
    assert.equal(factIn("The office no longer closes at 4").ends, true);
  });
});
