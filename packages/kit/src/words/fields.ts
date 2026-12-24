import { words } from "../words.js";

export const fieldWords = words({
  en: {
    showPassword: "Show the password",
    hidePassword: "Hide the password",
    clearSearch: "Clear the search",
    chooseFile: "Choose a file",
    chooseFiles: "Choose files",
    adding: "Adding…",
    wrongType: "“{name}” was not added: wrong type of file.",
    wrongTypeOf: "“{name}” was not added. Accepted: {types}.",
    oneOnly: "“{name}” was not added. Choose one file only.",
    moreRefused: "And {n} more.",
  },
  fr: {
    showPassword: "Afficher le mot de passe",
    hidePassword: "Masquer le mot de passe",
    clearSearch: "Effacer la recherche",
    chooseFile: "Choisir un fichier",
    chooseFiles: "Choisir des fichiers",
    adding: "Ajout…",
    wrongType: "« {name} » n’a pas été ajouté : type de fichier non accepté.",
    wrongTypeOf: "« {name} » n’a pas été ajouté. Acceptés : {types}.",
    oneOnly: "« {name} » n’a pas été ajouté. Choisissez un seul fichier.",
    moreRefused: "Et {n} de plus.",
  },
});
