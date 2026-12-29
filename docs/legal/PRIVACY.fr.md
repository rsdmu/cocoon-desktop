# Confidentialité

Application Cocoon et son site public. 28 décembre 2026. [English](PRIVACY.en.md) (les deux versions ont la même valeur).

## En bref

- Votre travail reste sur votre ordinateur. Cocoon Lab ne reçoit ni vos fichiers, ni vos conversations, ni vos courriels.
- Aucun compte Cocoon, aucune statistique d’utilisation, aucun rapport de panne, aucune publicité.
- Quelque chose va vers un autre service seulement quand vous l’utilisez : une connexion, une page Web, un téléchargement, le volet Word, un module. Une exception : sous Windows et Linux, un dictionnaire d’orthographe peut être téléchargé de Google.
- Cocoon envoie un message ou ajoute un fichier à votre compte seulement après votre accord.

## Qui est responsable

Vous décidez de ce que Cocoon traite. Au travail, votre organisation est responsable des renseignements personnels qu’elle traite avec Cocoon. Cocoon Lab ne les détient pas, ne peut pas les voir et ne les traite pas pour vous.

Cocoon Lab, à Montréal, au Québec, est responsable seulement de ce que vous lui envoyez vous-même, comme un courriel.

## Ce qui reste sur votre ordinateur

Les conversations, les documents de travail, ce que vous avez demandé à Cocoon de retenir, les copies faites avant de remplacer un fichier, les paramètres et les jetons de connexion sont chiffrés. La clé est gardée par votre système s’il offre un endroit pour elle; sinon, dans un fichier que seul votre compte d’ordinateur peut lire.

Quand vous parlez au lieu d’écrire, votre ordinateur change le son en mots. Le son ne va nulle part. Il n’est pas écrit sur le disque, sauf quand vous enregistrez une réunion : il est alors chiffré et gardé avec sa conversation jusqu’à ce que vous le supprimiez, et vous pouvez supprimer le son seul. Le micro s’ouvre seulement quand vous appuyez sur son bouton. Dites aux autres que vous enregistrez.

Deux choses ne sont pas chiffrées par Cocoon : les fichiers que vous enregistrez, et la liste des dossiers autorisés et des fichiers enregistrés. Protégez votre ordinateur par un mot de passe et le chiffrement du disque.

## Ce qui sort, et quand

| Quand | Qui le reçoit | Quoi |
|---|---|---|
| Vous téléchargez l’assistant, ou les fichiers de la voix | Hugging Face | Une demande de téléchargement |
| Vous connectez un compte | Google ou Microsoft | Votre connexion, puis vos recherches et les éléments demandés |
| Vous approuvez un message ou un fichier | Google ou Microsoft | Ce message ou ce fichier |
| Vous donnez une adresse Web | Ce site | Une demande de la page, sans témoins |
| Vous ouvrez le volet Word | Microsoft | Une demande de son script Office, pas votre document |
| Vous jumelez un téléphone | Votre téléphone, sur votre réseau | Une conversation et ses documents |
| Vous écrivez, sous Windows ou Linux | Google | Une demande de dictionnaire d’orthographe, pas votre texte |
| Vous autorisez un module | Selon le module | Le programme d’un module peut envoyer des données lui-même. Autorisez seulement ceux en qui vous avez confiance |

Ces services voient votre adresse IP, comme à toute visite, et suivent leurs propres politiques. Ils peuvent traiter des données hors du Québec et du Canada.

## Google et Microsoft

Les connexions sont désactivées au départ, puis en lecture seule. Cocoon lit les courriels, les fichiers et les événements seulement pour faire ce que vous demandez. Ce qu’il lit est traité sur votre ordinateur; des passages peuvent rester dans la conversation, chiffrés, jusqu’à sa suppression.

L’utilisation et le transfert par Cocoon des informations reçues des API de Google respectent la [politique sur les données des utilisateurs des services d’API de Google](https://developers.google.com/terms/api-services-user-data-policy), y compris les exigences d’utilisation limitée. Les données de Google ou de Microsoft ne sont pas vendues, ne servent pas à la publicité et ne servent pas à entraîner des modèles d’IA.

Pour mettre fin à l’accès, déconnectez le compte dans Cocoon. Cocoon demande à Google de l’annuler. Microsoft n’offre pas ce moyen à ce type d’application : retirez donc aussi Cocoon dans [account.live.com/consent/Manage](https://account.live.com/consent/Manage) (compte personnel) ou [myapps.microsoft.com](https://myapps.microsoft.com) (compte professionnel). Pour Google, vous pouvez vérifier dans [myaccount.google.com/permissions](https://myaccount.google.com/permissions).

## Combien de temps, et comment supprimer

- Conversations et leurs documents de travail : jusqu’à ce que vous les supprimiez, sauf si vous choisissez 0, 30, 90 ou 365 jours dans les paramètres. Vous pouvez tout supprimer à tout moment. Les factures que vous déposez dans la fenêtre pour en faire une feuille sont gardées avec cette feuille, et supprimées avec elle. Quand vous demandez ce qui a été dit dans vos conversations passées, des passages restent dans la nouvelle jusqu’à ce que vous la supprimiez. La recherche ne porte jamais sur les conversations sans mémoire. Ce que vous avez demandé à Cocoon de retenir reste jusqu’à ce que vous le supprimiez dans les paramètres, une ligne à la fois ou tout à la fois. Une ligne que vous supprimez avec « Oublie … » reste aussi dans cette conversation, pour que vous puissiez annuler, jusqu’à ce que vous supprimiez la conversation.
- Téléphone : l’accès se termine après 12 heures au plus, ou quand l’ordinateur est verrouillé.
- Copies des fichiers remplacés : pendant le temps choisi au même endroit, ou jusqu’à ce que vous les y supprimiez. Supprimer les conversations les laisse. Valeurs entrées pour configurer une connexion : jusqu’à ce que vous supprimiez le dossier de données de Cocoon.
- Quand vous retirez Cocoon, depuis ses paramètres ou avec le programme de désinstallation de Windows, il demande ce que devient ce que vous avez fait : le garder, le supprimer dans 90 jours ou le supprimer maintenant. Sauf si vous en décidez autrement, tout reste. Les 90 jours ne sont pas offerts sous Linux et ne comptent plus si vous rouvrez Cocoon. Si vous mettez vous-même l’application Mac à la corbeille, rien n’est demandé et tout reste. Pour tout effacer vous-même, supprimez `cocoon-state` dans le dossier de données d’application de votre compte. Les fichiers enregistrés ailleurs restent.

## Décisions automatisées

Cocoon propose des textes et des modifications; une personne les accepte ou les refuse. Il n’est pas fait pour décider du sort de personnes. Une organisation qui s’en sert pour préparer une telle décision garde ses propres obligations d’informer et de réviser.

## Vos droits

Ce que Cocoon garde est entre vos mains : vous pouvez le lire, le corriger, l’exporter et le supprimer sur votre ordinateur. Si une organisation utilise Cocoon avec des renseignements sur vous, adressez-vous à elle.

Pour ce que vous avez envoyé à Cocoon Lab, vous pouvez demander l’accès, la rectification ou la suppression, ou retirer votre consentement. La personne ayant la plus haute autorité chez Cocoon Lab est responsable de la protection des renseignements personnels : [rashid@cocoonlab.ai](mailto:rashid@cocoonlab.ai). Vous pouvez aussi porter plainte à la [Commission d’accès à l’information](https://www.cai.gouv.qc.ca) au Québec, au [Commissariat à la protection de la vie privée du Canada](https://www.priv.gc.ca) ou à l’autorité de votre lieu de résidence.

## Ce site

Il ne dépose aucun témoin et ne fait aucun suivi. Votre navigateur garde votre langue et votre thème. L’hébergeur du site et GitHub, où se trouvent les programmes d’installation et le code source, reçoivent des données de connexion ordinaires, comme votre adresse IP.

## Modifications

Toute modification de cet avis est datée ici et gardée dans l’historique public du projet. Une nouvelle utilisation de données sera annoncée avant de commencer.
