# Évaluation des facteurs relatifs à la vie privée : Cocoon

Fiche à compléter par l’organisme public. Les faits sur le produit sont déjà remplis, d’après le code au 24 décembre 2026 ([carte des données](DATA_MAP.md)). Les cases « à compléter » demandent votre jugement : Cocoon Lab ne peut pas conclure à votre place. [English](PIA_TEMPLATE.en.md)

Cadre : Loi sur l’accès (RLRQ, c. A-2.1), art. 63.5. L’évaluation est proportionnée à la sensibilité, à la finalité, à la quantité, à la répartition et au support des renseignements. Votre comité sur l’accès à l’information est consulté **dès le début du projet**. Vérifiez le texte en vigueur sur LégisQuébec.

## 1. Le projet

| | |
|---|---|
| Organisme, service | À compléter |
| Responsable du projet | À compléter |
| Responsable de la protection des renseignements personnels | À compléter |
| Comité consulté le | À compléter |
| Produit et version | Cocoon, version : à compléter |
| But et besoin | À compléter (ex. : réviser des lettres, vérifier un budget) |
| Personnes qui l’utiliseront | À compléter |
| Autres solutions examinées | À compléter |

## 2. Les renseignements

| Catégorie | Nécessaire au but? | Sensible? | Personnes concernées, quantité |
|---|---|---|---|
| À compléter (ex. : nom et adresse de citoyens) | | | |
| À compléter (ex. : dossiers d’employés) | | | |

À exclure de l’usage : à compléter (ex. : renseignements de santé, dossiers de cour).

## 3. Le parcours des renseignements (faits du produit)

| Étape | Ce que fait Cocoon |
|---|---|
| Collecte | Lit les fichiers et les dossiers que la personne choisit. Aucune collecte par Cocoon Lab |
| Utilisation | L’assistant fonctionne sur l’ordinateur, sans Internet |
| Conservation | Conversations et documents de travail chiffrés (AES-256-GCM), 90 jours par défaut; 0, 30, 90 ou 365 au choix |
| Non chiffré par Cocoon | Fichiers enregistrés, copies avant remplacement (sans limite de durée), liste des dossiers autorisés et des enregistrements |
| Communication | Aucune à Cocoon Lab. Vers Google, Microsoft, un site ou un module seulement si la personne l’active |
| Destruction | Suppression dans les paramètres. Les copies et le dossier `cocoon-state` se suppriment à la main |
| Portabilité (art. 63.5, al. 3) | Export en Word, Excel, PowerPoint, courriel |

## 4. Paramètres par défaut

L’article 63.7 vise les services offerts au public. Pour un usage interne, c’est une bonne pratique.

| Paramètre | Au départ |
|---|---|
| Google, Microsoft, pages Web | Désactivés, puis lecture seule pour les comptes |
| Envoi d’un message ou d’un fichier | Accord demandé chaque fois |
| Statistiques et rapports de panne | N’existent pas |
| Accès aux dossiers | Aucun avant une autorisation |
| Téléphone | Aucun; une conversation, 12 heures au plus, sans droit d’approuver |

## 5. Communication hors du Québec (art. 70.1)

Cocoon seul, sans connexion ni module, ne communique pas le contenu du travail. Des demandes techniques, avec l’adresse IP, peuvent aller à Hugging Face (téléchargement de l’assistant), à Microsoft (script du volet Word) et à Google (dictionnaire d’orthographe, sous Windows et Linux).

Si vous activez Google, Microsoft ou un module qui communique :

| À évaluer | Réponse |
|---|---|
| Sensibilité et finalité | À compléter |
| Lieu de traitement selon votre contrat avec le fournisseur | À compléter |
| Mesures de protection, y compris contractuelles | À compléter |
| Régime juridique de ce lieu | À compléter |
| Entente écrite | À compléter |
| Protection adéquate? | À compléter |

## 6. Décisions automatisées (art. 65.2)

Cocoon propose; une personne accepte ou refuse ses modifications. Il ne rend pas de décision. Si une décision sur une personne était fondée **exclusivement** sur un traitement automatisé, l’organisme devrait l’en informer et permettre la révision par un membre du personnel.

Usage prévu pour préparer des décisions sur des personnes : à compléter.

## 7. Risques et mesures

| Risque | Mesure du produit | Mesure de l’organisme | Risque restant |
|---|---|---|---|
| Ordinateur perdu ou volé | Conversations chiffrées; copies et fichiers enregistrés non chiffrés | Chiffrer le disque, mot de passe, verrouillage | À compléter |
| Conservation trop longue | Durée réglable | Fixer la durée; vider `backups` selon votre calendrier de conservation (art. 73) | À compléter |
| Réponse inexacte | Modifications visibles, que la personne accepte ou refuse | Relire, former le personnel | À compléter |
| Envoi à la mauvaise personne | Destinataire et contenu montrés avant l’envoi | Garder la lecture seule, sauf besoin | À compléter |
| Instruction cachée dans un fichier | Contenu traité comme une donnée; accord avant tout envoi | Ouvrir des fichiers de source connue | À compléter |
| Module non fiable | Déclare ce qu’il fait; désactivé au départ. Cocoon ne peut pas contenir son programme | Interdire ou approuver les modules | À compléter |
| Accès par un téléphone | Quatre chiffres à comparer, 12 heures au plus | Permettre ou non | À compléter |

## 8. Incident de confidentialité (art. 63.8 à 63.11)

Cocoon Lab ne détient pas vos renseignements et ne peut pas voir un incident chez vous. L’organisme réduit le risque, avise avec diligence la Commission et les personnes en cas de risque de préjudice sérieux, et tient un registre. Pour une faille du produit : avis de sécurité privé du projet sur GitHub.

Personne à joindre à l’interne : à compléter.

## 9. Conclusion

| | |
|---|---|
| Usages permis | À compléter |
| Usages interdits | À compléter |
| Connexions et modules permis | À compléter |
| Durée de conservation choisie | À compléter |
| Mesures à prendre, par qui, pour quand | À compléter |
| Décision, nom, date | À compléter |
| Prochaine révision (nouvelle version, nouvelle connexion, nouvel usage) | À compléter |

Guide de la Commission d’accès à l’information : [Réaliser une évaluation des facteurs relatifs à la vie privée, version 3.1](https://www.cai.gouv.qc.ca/uploads/pdfs/CAI_GU_EFVP.pdf).
