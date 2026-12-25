# Contributing

[Français](#contribuer)

Small, focused changes are the easiest to accept. For anything large, open an issue first. A vulnerability goes through [SECURITY.md](SECURITY.md), never a public issue.

## Build

You need Node 22, and Python 3.11 for office files and text recognition.

```bash
npm ci
npm run build
python3.11 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"                        # office files, OCR, Python tests
npm run serve -- --model scripted              # the interface, no model needed
```

[AGENTS.md](AGENTS.md) says where things go, what may import what, and how to add a kit part, a route, a connection, a plugin or a document kind.

## Check

```bash
npm run test:health       # layers, cycles, long functions, dead exports
npm run test:style        # colours and sizes only from the kit
npm run test:gateway      # the local server (build first)
npm run test:ui           # the interface
```

Run also `npm run test:licenses` if you touched a dependency, and `npm run test:python` if you touched office files, OCR or packaging. New behaviour comes with a test. In the pull request, say what you ran, what failed and what you did not run.

## Rules

- **No real data.** Tests, examples, screenshots and issues use invented people, addresses and documents. Never a client's file, even with the names removed. No password, key or token.
- **English and French.** Every word a person reads exists in both, written and not machine-literal. If you only write one, say so and a reviewer will help.
- **The person decides.** Nothing changes a document or leaves the computer without approval. No telemetry, no account, no silent network call.
- **Licences.** Dependencies, fonts, models and data must be permissive (for example Apache-2.0, MIT, BSD, ISC; OFL for fonts) and recorded in `docs/MANIFESTS.json`.
- **AI tools are welcome.** You answer for what you submit: read it, test it, and be sure you have the right to give it.

## Sign your commits

Contributions come in under [Apache-2.0](LICENSE), the licence of the project (its section 5). You keep your copyright. There is no contributor agreement to sign. Instead, each commit certifies the [Developer Certificate of Origin 1.1](https://developercertificate.org/): you wrote it, or have the right to submit it.

```bash
git commit -s        # adds: Signed-off-by: Your Name <your@email>
git rebase --signoff main   # if you forgot
```

Use a name and an address you accept to see public for good. A GitHub `noreply` address is fine. If your employer owns your work, get its permission first.

## Review

The maintainer reviews when time allows; the goal is a first answer in 14 days. After that, a polite reminder is welcome. A refusal comes with a reason.

---

# Contribuer

Les petits changements ciblés sont les plus faciles à accepter. Pour un gros changement, ouvrez d’abord un ticket. Une vulnérabilité passe par [SECURITY.md](SECURITY.md), jamais par un ticket public.

- **Compiler et vérifier** : les commandes sont les mêmes que [ci-dessus](#build). Dites dans la demande de tirage ce que vous avez exécuté, ce qui a échoué et ce que vous n’avez pas exécuté. Un nouveau comportement vient avec un test.
- **Aucune donnée réelle** : les tests, exemples, captures d’écran et tickets utilisent des personnes, adresses et documents inventés. Jamais le dossier d’un client, même anonymisé. Aucun mot de passe, clé ou jeton.
- **Français et anglais** : chaque mot affiché existe dans les deux langues. Si vous n’en écrivez qu’une, dites-le.
- **La personne décide** : rien ne modifie un document ni ne quitte l’ordinateur sans approbation. Aucune télémétrie, aucun compte, aucun appel réseau silencieux.
- **Licences** : seulement des composants, polices, modèles et données sous licence permissive, inscrits dans `docs/MANIFESTS.json`.
- **Outils d’IA** : ils sont permis. Vous répondez de ce que vous soumettez.
- **Signature** : les contributions sont reçues sous [Apache-2.0](LICENSE). Vous gardez votre droit d’auteur et n’avez aucune entente à signer. Chaque commit atteste le [Developer Certificate of Origin 1.1](https://developercertificate.org/) (en anglais) : vous l’avez écrit ou avez le droit de le soumettre. Utilisez `git commit -s`, avec un nom et une adresse que vous acceptez de voir publics pour de bon.
- **Révision** : l’objectif est une première réponse en 14 jours.
