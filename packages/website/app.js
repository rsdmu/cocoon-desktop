/* Cocoon public website: EN/FR words, light and dark, and the downloads read from the manifest. No dependency, no outside request. */
(function () {
  "use strict";

  const PLATFORMS = ["macos-arm64", "windows-x64", "windows-arm64"];

  const TRANSLATIONS = {
    en: {
      skipToMain: "Skip to main content",
      navDownload: "Download",
      navWhatItDoes: "What it does",
      navHelp: "Help",
      navLabel: "Primary navigation",
      languageLabel: "Language",
      themeLabel: "Dark theme",
      homeLabel: "Cocoon, home page",
      footerLabel: "Footer navigation",

      indexTitle: "Cocoon: free, open-source local AI for everyday work",
      indexDescription: "Free, open-source local AI for everyday work on Mac and Windows. Letters, spreadsheets, slides and email, on your own computer.",
      heroHeading: "Say what you need. It is done on your computer.",
      heroLead: "Free, open-source local AI for everyday work on Mac and Windows. It proposes, you decide. No account, no subscription.",
      heroCtaDefault: "Download Cocoon",
      heroCtaMac: "Download Cocoon for Mac",
      heroCtaWin: "Download Cocoon for Windows",
      heroSwitchOs: "Which computers",
      releasePending: "Version {version} is being prepared. Its installers are not published yet.",

      stillLabel: "Drawing of Cocoon. A letter in Word with two proposed changes, the old words crossed out and the new ones marked. Under it, Cocoon says what it proposes and names its source, beside Reject and Accept, and a line to ask for something else.",
      stillCaption: "Drawn for this page, with an invented letter.",
      stillName: "Letter to the partners",
      stillState: "Word · 2 changes to review",
      stillDate: "June 3",
      stillTitle: "Training day on June 18",
      stillHello: "Hello,",
      stillP1a: "Thank you for hosting our training day. ",
      stillOld1: "We would like to take this opportunity to inform you that the doors will be opening at 8:30.",
      stillNew1: "Doors open at 8:30.",
      stillP2: "Here is the budget we agreed on.",
      stillRoom: "Room",
      stillMeals: "Meals",
      stillMaterial: "Material",
      stillTravel: "Travel",
      stillTotal: "Total",
      stillV1: "$1,200",
      stillV2: "$2,450",
      stillV3: "$650",
      stillV4: "$1,100",
      stillVOld: "$5,040",
      stillVNew: "$5,400",
      stillAccept: "Accept",
      stillDecline: "Reject",
      stillAnswer1: "I shortened the first paragraph.",
      stillAnswer2: "The four lines of the budget add up to $5,400, not $5,040.",
      stillSource: "Budget.xlsx, B2 to B5",
      stillWrite: "Ask Cocoon",

      tasksHeading: "Five everyday tasks",
      tasksIntro: "Cocoon opens only the files you choose. It proposes changes, and you accept or reject each one.",
      taskEmailTitle: "Email",
      taskEmailDesc: "Summarize a long thread and draft a clear reply. Nothing is sent without your approval.",
      taskWordTitle: "Word documents",
      taskWordDesc: "Write a letter or a report, or revise an existing file and keep its formatting.",
      taskExcelTitle: "Excel spreadsheets",
      taskExcelDesc: "Check formulas, build a chart, summarize a budget. Totals are calculated with formulas.",
      taskPptTitle: "PowerPoint presentations",
      taskPptDesc: "Turn notes or a document into clear slides, with speaking notes.",
      taskDocsTitle: "PDFs, scanned pages and search",
      taskDocsDesc: "Read PDFs and scans in English and French, and search your folders. Answers name the page they come from.",

      placesHeading: "Where you use it",
      placesIntro: "Wherever you ask from, the work is done on your computer.",
      placeWindowTitle: "In its window or your browser",
      placeWindowDesc: "Open Cocoon as an application, or in a browser on the same computer.",
      placeWordTitle: "In Microsoft Word",
      placeWordDesc: "A pane beside your document. You keep writing in Word and ask Cocoon there.",
      placePhoneTitle: "On your phone",
      placePhoneDesc: "Connect a phone on the same network to go on with one document. Approvals stay on the computer.",

      optionalHeading: "Off until you turn it on",
      optionalIntro: "Cocoon needs none of this to work. Before you turn something on, it shows what it may read and which sites it may reach.",
      optionalConnections: "Connections",
      optionalPlugins: "Plugins",
      stateOff: "Off",
      optGoogleDesc: "Read your email, files and calendar when you ask.",
      optMicrosoftDesc: "Read your email, files and calendar when you ask.",
      optBrowserTitle: "Web pages",
      optBrowserDesc: "Read a page you name. Submitting anything waits for your approval.",
      optPluginsTitle: "Commands and tools",
      optPluginsDesc: "Add commands, a writing style or tools. You accept what each plugin may do first.",

      privateHeading: "Your work stays on your computer unless you send it",
      privateOfflineTitle: "Works offline",
      privateOfflineDesc: "The assistant runs on your computer. Your files are not uploaded to be read.",
      privateApprovalTitle: "You have the last word",
      privateApprovalDesc: "If something is about to leave, Cocoon shows exactly what, and waits for your yes.",
      privateBackupTitle: "You can go back",
      privateBackupDesc: "Cocoon keeps a copy of a file before it changes it.",
      privateFreeTitle: "Free and open source",
      privateFreeDesc: "No account, no tracking. The source code is under the Apache-2.0 licence.",
      offerHeading: "Free, with help if you want it",
      offerFreeTitle: "Cocoon is free",
      offerFreeDesc: "Every feature is included, at home and at work. No feature is behind a payment.",
      offerServiceTitle: "Paid setup and maintenance",
      offerServiceDesc: "Cocoon Lab can install, set up and maintain Cocoon on your organization’s computers. The work and its price are agreed in writing first.",
      offerServiceAct: "Contact Cocoon Lab",
      offerSupportTitle: "Supporting the project is optional",
      offerSupportDesc: "It unlocks nothing and gives no tax receipt. This site takes no payment.",

      stepsHeading: "From download to finished work",
      step1Title: "Download",
      step1Desc: "One file for your Mac or your PC.",
      step2Title: "Install",
      step2Desc: "Cocoon checks your computer, then downloads what it needs, once.",
      step3Title: "Pick a file or example",
      step3Desc: "Open one of your documents, or try with an example.",
      step4Title: "Save your finished work",
      step4Desc: "Review the changes, accept the ones you want, and save.",

      downloadTitle: "Download Cocoon",
      downloadDescription: "Cocoon for Mac and Windows, on computers with 16 GB of memory or more. Free and open source.",
      downloadLead: "Choose your computer. No sign-up.",
      platformHeading: "Your computer",
      platformMacArmTab: "Mac (Apple Silicon)",
      platformWinX64Tab: "Windows (x64)",
      platformWinArmTab: "Windows (ARM64)",
      pendingTitle: "Not published yet",
      pendingBody: "The installers for this computer are still being prepared. The source code is available now.",
      sourceAct: "Get the source code",
      requirementMac: "macOS 14 or newer",
      requirementWin: "Windows 11",
      notYet: "Not ready yet for Linux, nor for a Mac with an Intel chip.",
      unsure: "Not sure? Cocoon checks your computer before downloading the model and tells you which version fits.",
      notSupported: "Computers with 8 GB of memory are not supported.",
      forCocoon: "Most recent computers",
      forMax: "Powerful computers",
      specPc: "Windows PC",
      specSystem: "System",
      specInternet: "Internet",
      macCocoon: "M1 or newer, 16 GB of memory (24 GB recommended)",
      macMax: "M Pro or M Max chip, 24 GB (32 GB recommended)",
      pcCocoon: "Recent 8-core processor, 16 GB (24 GB or more recommended)",
      pcMax: "Not available yet",
      space: "25 GB on an SSD",
      systems: "macOS 14 or Windows 11",
      internet: "Only to download, or for accounts you connect",
      sizesHeading: "Which computers",
      specInstalledSize: "Free space",
      downloadArtifactBtn: "Download",
      verifyHeading: "Check your download",
      verifyBody: "Compare the checksum of the file with this one. The command below shows it:",
      needHelpLink: "Installing and first steps",

      helpTitle: "Help",
      helpDocTitle: "Help: install and use Cocoon",
      helpDescription: "Install Cocoon, do a first task, see which computers suit it, use the Word pane, a phone, connections and plugins, and stay in control of your files.",
      helpLead: "Install Cocoon, get a first result, and stay in control of your files.",
      tocLabel: "Help topics",
      helpInstallHeading: "Installing",
      helpInstallMac: "Mac (Apple Silicon): open the .dmg file and drag Cocoon into Applications.",
      helpInstallWin: "Windows (x64 & ARM64): run the setup file. It installs for your user only, without administrator rights.",
      helpInstallOffline: "Cocoon then downloads its assistant, once. After that, no connection is needed.",
      helpFirstTaskHeading: "Your first task",
      helpFirstStep1: "Open Cocoon and choose English or Français.",
      helpFirstStep2: "Say what you need, open a file, or try an example.",
      helpFirstStep3: "The document opens. What you ask for next is written under it, and Cocoon marks its changes in the text.",
      helpFirstStep4: "Accept or reject each change, then save.",
      helpSizesHeading: "Which computers",
      helpSizesBody: "Cocoon comes in two sizes that do the same tasks. It checks your computer and takes the one that fits. Computers with 8 GB of memory are not supported.",
      helpSizeMedium: "Cocoon: 16 GB of memory or more.",
      helpSizeLarge: "Cocoon Max: a Mac with an M Pro or M Max chip and 24 GB of memory or more. Not available on a PC yet.",
      helpWordHeading: "Cocoon in Microsoft Word",
      helpWordBody: "In Cocoon, open Settings, then Devices, and choose Install beside Microsoft Word. A pane then opens beside your document. Your text goes only to Cocoon on the same computer, which must be open. Word needs a connection to load Microsoft’s own add-in script. At work, your administrator may have to allow the pane.",
      helpPhoneHeading: "Cocoon on your phone",
      helpPhoneBody: "In Cocoon, open Settings, then Devices. Connect a phone and scan the code with its camera. Allow it only if both screens show the same four digits. The phone must be on the same network. It sees the document you have open, or the whole conversation when none is. It cannot approve what leaves the computer.",
      helpConnectionsHeading: "Connections and plugins",
      helpConnectionsBody: "Google Workspace, Microsoft 365, web pages and plugins are optional and off at first. A connection starts read-only. Sending, sharing, deleting or submitting always waits for your approval.",
      helpConnectionsSetup: "Google and Microsoft ask for setup values the first time. At work, your administrator registers Cocoon in your organization, approves what it may read, and gives you these values. At home, you can create them in your own Google or Microsoft account.",
      helpGoogleData: "Cocoon’s use of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements. It is never used for advertising or to train a model.",
      helpPluginsBody: "A plugin adds commands or tools. Cocoon shows what it may do before you turn it on. Install only plugins you trust.",
      helpPrivacyHeading: "Privacy and your files",
      helpPrivacyBody: "Cocoon has no account, no tracking and no usage statistics. It reads only the files you choose and the folders you allow. You can take a permission back at any time.",
      helpUndoHeading: "Going back to an earlier version",
      helpUndoBody: "Before Cocoon changes a file, it checks that nobody else changed it and keeps a copy. You can restore that copy after you save.",

      privacyDocTitle: "Privacy: what Cocoon keeps and what leaves",
      privacyDescription: "What Cocoon keeps on your computer, what leaves it and when, how long, and how to delete it.",
      privacyTitle: "Privacy",
      privacyLead: "The Cocoon application and this site. December 25, 2026.",
      privacyTocLabel: "Privacy topics",
      privacyShortHeading: "In short",
      privacyShort1: "Your work stays on your computer. Cocoon Lab does not receive your files, conversations or emails.",
      privacyShort2: "No Cocoon account, no usage statistics, no crash reports, no advertising.",
      privacyShort3: "Cocoon sends a message or adds a file to your account only after you approve it.",
      privacyResponsibleHeading: "Who is responsible",
      privacyResponsible1: "You decide what Cocoon works on. At work, your organization is responsible for the personal information it handles with Cocoon. Cocoon Lab does not hold it, cannot see it and does not process it for you.",
      privacyResponsible2: "Cocoon Lab, in Montréal, Québec, is responsible only for what you send it yourself, such as an email.",
      privacyStaysHeading: "What stays on your computer",
      privacyStays1: "Conversations, working documents, what you asked Cocoon to remember, the copies made before a file is replaced, settings and sign-in tokens are encrypted. The key is kept by your system when it offers a place for it; otherwise, in a file that only your computer account can read.",
      privacyStays2: "Two things are not encrypted by Cocoon: the files you save, and the list of allowed folders and saved files. Protect your computer with a password and disk encryption.",
      privacyLeavesHeading: "What leaves, and when",
      privacyLeaves1: "Downloading the assistant: Hugging Face receives a download request.",
      privacyLeaves2: "Connecting an account: Google or Microsoft receives your sign-in, your searches, the items you ask for, and the messages and files you approve.",
      privacyLeaves3: "Reading a web page: the site you name receives a request, without cookies.",
      privacyLeaves4: "Opening the Word pane: Microsoft receives a request for its Office script, not your document.",
      privacyLeaves5: "Pairing a phone: your phone receives, on your network, the document you have open and what was said about it, with the quotations in those answers. With none open, it receives the conversation and its documents.",
      privacyLeaves6: "Writing, on Windows or Linux: Google may receive a request for a spelling dictionary, not your text.",
      privacyLeaves7: "Allowing a plugin: a program in a plugin can send data by itself. Allow only those you trust.",
      privacyLeaves8: "These services see your IP address, as with any visit, and follow their own policies. They may process data outside Québec and Canada.",
      privacyAccountsHeading: "Google and Microsoft",
      privacyAccounts1: "Connections are off at first, then read-only. Cocoon reads emails, files and events only to do what you ask. What it reads is handled on your computer; passages may stay in the conversation, encrypted, until it is deleted.",
      privacyAccounts2: "Cocoon’s use and transfer of information received from Google APIs follows the Google API Services User Data Policy, including the Limited Use requirements. Data from Google or Microsoft is not sold, is not used for advertising, and is not used to train AI models.",
      privacyAccounts3: "To end access, disconnect in Cocoon. Cocoon asks Google to cancel it. Microsoft gives no such means to this kind of application, so also remove Cocoon on Microsoft’s page.",
      privacyAccounts4: "Google’s policy",
      privacyAccounts5: "Access to a Google account",
      privacyAccounts6: "Access to a personal Microsoft account",
      privacyAccounts7: "Access to a Microsoft work account",
      privacyDeleteHeading: "How long, and how to delete",
      privacyDelete1: "Conversations and their working documents: until you delete them, unless you choose 0, 30, 90 or 365 days in Settings. You can delete them all at any time. What you asked Cocoon to remember stays until you delete it in Settings, one line at a time or all at once.",
      privacyDelete2: "Phone: access ends after 12 hours at most, or when the computer is locked.",
      privacyDelete3: "Copies of replaced files: for the time chosen in the same setting, or until you delete them there. Deleting conversations leaves them. The values entered to set up a connection: until you delete Cocoon’s data folder.",
      privacyDelete4: "When you remove Cocoon, from its settings or with the uninstaller of Windows, it asks what becomes of what you made: keep it, delete it in 90 days, or delete it now. Unless you choose otherwise, it stays. The 90 days are not offered on Linux, and they end if you open Cocoon again. If you put the Mac app in the Trash yourself, nothing is asked and it stays. To erase everything yourself, delete “cocoon-state” in the application data folder of your account. Files you saved elsewhere stay.",
      privacyDecisionsHeading: "Automated decisions",
      privacyDecisions1: "Cocoon proposes text and changes; a person accepts or rejects them. It is not made to decide about people. An organization that uses it to help with such a decision keeps its own duties to inform and to review.",
      privacyRightsHeading: "Your rights",
      privacyRights1: "What Cocoon keeps is in your hands: you can read, correct, export and delete it on your computer. If an organization uses Cocoon with information about you, ask that organization.",
      privacyRights2: "For what you sent to Cocoon Lab, you can ask for access, correction or deletion, or withdraw your consent. The person with the highest authority at Cocoon Lab is responsible for the protection of personal information. You can also complain to the authority where you live.",
      privacyRights3: "Write to rashid@cocoonlab.ai",
      privacyRights4: "Commission d’accès à l’information (Québec)",
      privacyRights5: "Privacy Commissioner of Canada",
      privacySiteHeading: "This site",
      privacySite1: "It sets no cookies and does no tracking. Your browser keeps your language and theme. The host of the site and GitHub, where the installers and the source code are, receive ordinary connection data such as your IP address.",
      privacySite2: "A change to this notice is dated here. A new use of data will be announced before it begins.",

      footerSource: "Source code",
      footerReleases: "Releases",
      footerLicences: "Licences",
      footerCommunity: "Community",
      footerPrivacy: "Privacy & Security",
      footerTerms: "Terms of use",
      footerAccessibility: "Accessibility",

      termsDocTitle: "Using Cocoon",
      termsDescription: "What you can expect from Cocoon: your rights, the limits of an AI assistant, warranty and responsibility.",
      accessibilityDocTitle: "Accessibility of Cocoon",
      accessibilityDescription: "The accessibility goal of Cocoon, what was checked, what was not, and how to report a barrier.",

      footerNote: "Cocoon is free, open-source software under the Apache-2.0 licence. This site has no tracking.",
      footerMarks: "Excel, Microsoft, Microsoft 365, PowerPoint, Windows and Word are trademarks of the Microsoft group of companies. Google Workspace is a trademark of Google LLC. Apple, Mac and macOS are trademarks of Apple Inc. Cocoon is not affiliated with or endorsed by these companies.",
    },
    fr: {
      skipToMain: "Aller au contenu principal",
      navDownload: "Télécharger",
      navWhatItDoes: "Ce que fait Cocoon",
      navHelp: "Aide",
      navLabel: "Navigation principale",
      languageLabel: "Langue",
      themeLabel: "Thème sombre",
      homeLabel: "Cocoon, page d’accueil",
      footerLabel: "Navigation de pied de page",

      indexTitle: "Cocoon : IA locale, gratuite et libre pour le travail quotidien",
      indexDescription: "IA locale, gratuite et libre pour le travail quotidien sur Mac et Windows. Lettres, tableaux, diapositives et courriels, sur votre ordinateur.",
      heroHeading: "Dites ce qu’il vous faut. Tout se fait sur votre ordinateur.",
      heroLead: "IA locale, gratuite et libre pour le travail quotidien sur Mac et Windows. Cocoon propose, vous décidez. Sans compte ni abonnement.",
      heroCtaDefault: "Télécharger Cocoon",
      heroCtaMac: "Télécharger Cocoon pour Mac",
      heroCtaWin: "Télécharger Cocoon pour Windows",
      heroSwitchOs: "Quels ordinateurs",
      releasePending: "La version {version} est en préparation. Ses installateurs ne sont pas encore publiés.",

      stillLabel: "Dessin de Cocoon. Une lettre Word avec deux modifications proposées, les anciens mots barrés et les nouveaux marqués. Dessous, Cocoon dit ce qu’il propose et nomme sa source, à côté de Refuser et Accepter, et une ligne pour demander autre chose.",
      stillCaption: "Dessiné pour cette page, avec une lettre inventée.",
      stillName: "Lettre aux partenaires",
      stillState: "Word · 2 modifications à revoir",
      stillDate: "Le 3 juin",
      stillTitle: "Journée de formation du 18 juin",
      stillHello: "Bonjour,",
      stillP1a: "Merci d’accueillir notre journée de formation. ",
      stillOld1: "Nous profitons de l’occasion pour vous informer que l’ouverture des portes se fera à 8 h 30.",
      stillNew1: "Les portes ouvrent à 8 h 30.",
      stillP2: "Voici le budget convenu.",
      stillRoom: "Salle",
      stillMeals: "Repas",
      stillMaterial: "Matériel",
      stillTravel: "Déplacements",
      stillTotal: "Total",
      stillV1: "1 200 $",
      stillV2: "2 450 $",
      stillV3: "650 $",
      stillV4: "1 100 $",
      stillVOld: "5 040 $",
      stillVNew: "5 400 $",
      stillAccept: "Accepter",
      stillDecline: "Refuser",
      stillAnswer1: "J’ai raccourci le premier paragraphe.",
      stillAnswer2: "Les quatre lignes du budget donnent 5 400 $, et non 5 040 $.",
      stillSource: "Budget.xlsx, B2 à B5",
      stillWrite: "Demandez à Cocoon",

      tasksHeading: "Cinq tâches de tous les jours",
      tasksIntro: "Cocoon ouvre seulement les fichiers que vous choisissez. Il propose des modifications, et vous acceptez ou refusez chacune.",
      taskEmailTitle: "Courriel",
      taskEmailDesc: "Résumez un long échange et préparez une réponse claire. Rien n’est envoyé sans votre approbation.",
      taskWordTitle: "Documents Word",
      taskWordDesc: "Rédigez une lettre ou un rapport, ou révisez un fichier existant en gardant sa mise en forme.",
      taskExcelTitle: "Chiffriers Excel",
      taskExcelDesc: "Vérifiez des formules, créez un graphique, résumez un budget. Les totaux sont calculés par des formules.",
      taskPptTitle: "Présentations PowerPoint",
      taskPptDesc: "Transformez des notes ou un document en diapositives claires, avec des notes d’allocution.",
      taskDocsTitle: "PDF, pages numérisées et recherche",
      taskDocsDesc: "Lisez des PDF et des pages numérisées en français et en anglais, et cherchez dans vos dossiers. Les réponses nomment la page d’où elles viennent.",

      placesHeading: "Où l’utiliser",
      placesIntro: "Quel que soit l’appareil, le travail se fait sur votre ordinateur.",
      placeWindowTitle: "Dans sa fenêtre ou votre navigateur",
      placeWindowDesc: "Ouvrez Cocoon comme application, ou dans un navigateur du même ordinateur.",
      placeWordTitle: "Dans Microsoft Word",
      placeWordDesc: "Un volet à côté de votre document. Vous écrivez dans Word et demandez à Cocoon sur place.",
      placePhoneTitle: "Sur votre téléphone",
      placePhoneDesc: "Connectez un téléphone du même réseau pour continuer un document. Les approbations restent sur l’ordinateur.",

      optionalHeading: "Désactivé tant que vous ne l’activez pas",
      optionalIntro: "Cocoon n’a besoin de rien de cela pour fonctionner. Avant l’activation, il montre ce qui peut être lu et les sites qui peuvent être joints.",
      optionalConnections: "Connexions",
      optionalPlugins: "Modules",
      stateOff: "Désactivé",
      optGoogleDesc: "Lire vos courriels, fichiers et agenda quand vous le demandez.",
      optMicrosoftDesc: "Lire vos courriels, fichiers et agenda quand vous le demandez.",
      optBrowserTitle: "Pages Web",
      optBrowserDesc: "Lire une page que vous nommez. Tout envoi attend votre approbation.",
      optPluginsTitle: "Commandes et outils",
      optPluginsDesc: "Ajoutez des commandes, un style d’écriture ou des outils. Vous acceptez d’abord ce que chaque module peut faire.",

      privateHeading: "Votre travail reste sur votre ordinateur, sauf si vous l’envoyez",
      privateOfflineTitle: "Fonctionne hors ligne",
      privateOfflineDesc: "L’assistant fonctionne sur votre ordinateur. Vos fichiers ne sont pas téléversés pour être lus.",
      privateApprovalTitle: "Vous avez le dernier mot",
      privateApprovalDesc: "Si quelque chose doit sortir, Cocoon montre exactement quoi et attend votre accord.",
      privateBackupTitle: "Vous pouvez revenir en arrière",
      privateBackupDesc: "Cocoon garde une copie d’un fichier avant de le modifier.",
      privateFreeTitle: "Gratuit et libre",
      privateFreeDesc: "Sans compte ni suivi. Le code source est sous licence Apache-2.0.",
      offerHeading: "Gratuit, avec de l’aide si vous en voulez",
      offerFreeTitle: "Cocoon est gratuit",
      offerFreeDesc: "Toutes les fonctions sont incluses, à la maison comme au travail. Aucune n’est payante.",
      offerServiceTitle: "Installation et entretien payants",
      offerServiceDesc: "Cocoon Lab peut installer, configurer et entretenir Cocoon sur les ordinateurs de votre organisation. Le travail et son prix sont d’abord convenus par écrit.",
      offerServiceAct: "Écrire à Cocoon Lab",
      offerSupportTitle: "Soutenir le projet est facultatif",
      offerSupportDesc: "Votre soutien ne débloque rien et ne donne droit à aucun reçu fiscal. Ce site n’accepte aucun paiement.",

      stepsHeading: "Du téléchargement au travail terminé",
      step1Title: "Télécharger",
      step1Desc: "Un seul fichier, pour votre Mac ou votre PC.",
      step2Title: "Installer",
      step2Desc: "Cocoon vérifie votre ordinateur, puis télécharge ce qu’il lui faut, une seule fois.",
      step3Title: "Choisir un fichier ou un exemple",
      step3Desc: "Ouvrez un de vos documents, ou essayez avec un exemple.",
      step4Title: "Enregistrer votre travail",
      step4Desc: "Revoyez les modifications, acceptez celles que vous voulez et enregistrez.",

      downloadTitle: "Télécharger Cocoon",
      downloadDescription: "Cocoon pour Mac et Windows, sur les ordinateurs de 16 Go de mémoire ou plus. Gratuit et libre.",
      downloadLead: "Choisissez votre ordinateur. Sans inscription.",
      platformHeading: "Votre ordinateur",
      platformMacArmTab: "Mac (Apple Silicon)",
      platformWinX64Tab: "Windows (x64)",
      platformWinArmTab: "Windows (ARM64)",
      pendingTitle: "Pas encore publié",
      pendingBody: "Les installateurs pour cet ordinateur sont encore en préparation. Le code source est disponible dès maintenant.",
      sourceAct: "Obtenir le code source",
      requirementMac: "macOS 14 ou plus récent",
      requirementWin: "Windows 11",
      notYet: "Pas encore prêt pour Linux, ni pour un Mac avec une puce Intel.",
      unsure: "Vous hésitez? Cocoon vérifie votre ordinateur avant de télécharger le modèle et vous dit quelle version convient.",
      notSupported: "Les ordinateurs de 8 Go de mémoire ne conviennent pas.",
      forCocoon: "La plupart des ordinateurs récents",
      forMax: "Ordinateurs puissants",
      specPc: "PC Windows",
      specSystem: "Système",
      specInternet: "Internet",
      macCocoon: "M1 ou plus récent, 16 Go de mémoire (24 Go conseillés)",
      macMax: "Puce M Pro ou M Max, 24 Go (32 Go conseillés)",
      pcCocoon: "Processeur récent à 8 cœurs, 16 Go (24 Go ou plus conseillés)",
      pcMax: "Pas encore offert",
      space: "25 Go sur un disque SSD",
      systems: "macOS 14 ou Windows 11",
      internet: "Seulement pour télécharger, ou pour les comptes que vous connectez",
      sizesHeading: "Quels ordinateurs",
      specInstalledSize: "Espace libre",
      downloadArtifactBtn: "Télécharger",
      verifyHeading: "Vérifier votre téléchargement",
      verifyBody: "Comparez l’empreinte du fichier avec celle-ci. La commande ci-dessous l’affiche :",
      needHelpLink: "Installation et premiers pas",

      helpTitle: "Aide",
      helpDocTitle: "Aide : installer et utiliser Cocoon",
      helpDescription: "Installer Cocoon, faire une première tâche, voir quels ordinateurs conviennent, utiliser le volet Word, un téléphone, les connexions et les modules, et garder le contrôle de vos fichiers.",
      helpLead: "Installez Cocoon, obtenez un premier résultat et gardez le contrôle de vos fichiers.",
      tocLabel: "Sujets d’aide",
      helpInstallHeading: "Installation",
      helpInstallMac: "Mac (Apple Silicon) : ouvrez le fichier .dmg et glissez Cocoon dans Applications.",
      helpInstallWin: "Windows (x64 et ARM64) : lancez le fichier d’installation. Il installe Cocoon pour votre compte seulement, sans droits d’administrateur.",
      helpInstallOffline: "Cocoon télécharge ensuite son assistant, une seule fois. Après, aucune connexion n’est nécessaire.",
      helpFirstTaskHeading: "Votre première tâche",
      helpFirstStep1: "Ouvrez Cocoon et choisissez Français ou English.",
      helpFirstStep2: "Dites ce qu’il vous faut, ouvrez un fichier ou essayez un exemple.",
      helpFirstStep3: "Le document s’ouvre. Vos demandes suivantes s’écrivent dessous, et Cocoon marque ses modifications dans le texte.",
      helpFirstStep4: "Acceptez ou refusez chaque modification, puis enregistrez.",
      helpSizesHeading: "Quels ordinateurs",
      helpSizesBody: "Cocoon existe en deux formats qui font les mêmes tâches. Il vérifie votre ordinateur et prend celui qui convient. Les ordinateurs de 8 Go de mémoire ne conviennent pas.",
      helpSizeMedium: "Cocoon : 16 Go de mémoire ou plus.",
      helpSizeLarge: "Cocoon Max : un Mac avec une puce M Pro ou M Max et 24 Go de mémoire ou plus. Pas encore offert sur un PC.",
      helpWordHeading: "Cocoon dans Microsoft Word",
      helpWordBody: "Dans Cocoon, ouvrez Réglages, puis Appareils, et choisissez Installer à côté de Microsoft Word. Un volet s’ouvre ensuite à côté de votre document. Votre texte va seulement à Cocoon, sur le même ordinateur, qui doit être ouvert. Word a besoin d’une connexion pour charger le script de compléments de Microsoft. Au travail, votre administrateur devra peut-être autoriser le volet.",
      helpPhoneHeading: "Cocoon sur votre téléphone",
      helpPhoneBody: "Dans Cocoon, ouvrez Réglages, puis Appareils. Connectez un téléphone et balayez le code avec sa caméra. Autorisez-le seulement si les deux écrans montrent les quatre mêmes chiffres. Le téléphone doit être sur le même réseau. Il voit le document que vous avez ouvert, ou toute la conversation si aucun ne l’est. Il ne peut pas approuver ce qui sort de l’ordinateur.",
      helpConnectionsHeading: "Connexions et modules",
      helpConnectionsBody: "Google Workspace, Microsoft 365, les pages Web et les modules sont facultatifs et désactivés au départ. Une connexion commence en lecture seule. Envoyer, partager, supprimer ou soumettre attend toujours votre approbation.",
      helpConnectionsSetup: "Google et Microsoft demandent des valeurs de configuration la première fois. Au travail, votre administrateur inscrit Cocoon dans votre organisation, approuve ce qu’il peut lire et vous donne ces valeurs. À la maison, vous pouvez les créer dans votre propre compte Google ou Microsoft.",
      helpGoogleData: "L’utilisation par Cocoon des renseignements reçus des API de Google respecte la Google API Services User Data Policy, y compris ses exigences d’utilisation limitée (Limited Use). Ils ne servent jamais à la publicité ni à l’entraînement d’un modèle.",
      helpPluginsBody: "Un module ajoute des commandes ou des outils. Cocoon montre ce qu’il peut faire avant que vous l’activiez. Installez seulement les modules auxquels vous faites confiance.",
      helpPrivacyHeading: "Confidentialité et vos fichiers",
      helpPrivacyBody: "Cocoon n’a ni compte, ni suivi, ni statistiques d’utilisation. Il lit seulement les fichiers que vous choisissez et les dossiers que vous autorisez. Vous pouvez retirer une autorisation à tout moment.",
      helpUndoHeading: "Revenir à une version précédente",
      helpUndoBody: "Avant de modifier un fichier, Cocoon vérifie que personne d’autre ne l’a changé et en garde une copie. Vous pouvez rétablir cette copie après l’enregistrement.",

      privacyDocTitle: "Confidentialité : ce que Cocoon garde et ce qui sort",
      privacyDescription: "Ce que Cocoon garde sur votre ordinateur, ce qui en sort et quand, combien de temps, et comment le supprimer.",
      privacyTitle: "Confidentialité",
      privacyLead: "L’application Cocoon et ce site. 25 décembre 2026.",
      privacyTocLabel: "Sujets de confidentialité",
      privacyShortHeading: "En bref",
      privacyShort1: "Votre travail reste sur votre ordinateur. Cocoon Lab ne reçoit ni vos fichiers, ni vos conversations, ni vos courriels.",
      privacyShort2: "Aucun compte Cocoon, aucune statistique d’utilisation, aucun rapport de panne, aucune publicité.",
      privacyShort3: "Cocoon envoie un message ou ajoute un fichier à votre compte seulement après votre accord.",
      privacyResponsibleHeading: "Qui est responsable",
      privacyResponsible1: "Vous décidez de ce que Cocoon traite. Au travail, votre organisation est responsable des renseignements personnels qu’elle traite avec Cocoon. Cocoon Lab ne les détient pas, ne peut pas les voir et ne les traite pas pour vous.",
      privacyResponsible2: "Cocoon Lab, à Montréal, au Québec, est responsable seulement de ce que vous lui envoyez vous-même, comme un courriel.",
      privacyStaysHeading: "Ce qui reste sur votre ordinateur",
      privacyStays1: "Les conversations, les documents de travail, ce que vous avez demandé à Cocoon de retenir, les copies faites avant de remplacer un fichier, les paramètres et les jetons de connexion sont chiffrés. La clé est gardée par votre système s’il offre un endroit pour elle; sinon, dans un fichier que seul votre compte d’ordinateur peut lire.",
      privacyStays2: "Deux choses ne sont pas chiffrées par Cocoon : les fichiers que vous enregistrez, et la liste des dossiers autorisés et des fichiers enregistrés. Protégez votre ordinateur par un mot de passe et le chiffrement du disque.",
      privacyLeavesHeading: "Ce qui sort, et quand",
      privacyLeaves1: "Téléchargement de l’assistant : Hugging Face reçoit une demande de téléchargement.",
      privacyLeaves2: "Connexion d’un compte : Google ou Microsoft reçoit votre connexion, vos recherches, les éléments demandés, ainsi que les messages et les fichiers que vous approuvez.",
      privacyLeaves3: "Lecture d’une page Web : le site que vous nommez reçoit une demande, sans témoins.",
      privacyLeaves4: "Ouverture du volet Word : Microsoft reçoit une demande de son script Office, pas votre document.",
      privacyLeaves5: "Jumelage d’un téléphone : votre téléphone reçoit, sur votre réseau, le document ouvert et ce qui en a été dit, avec les citations de ces réponses. Si aucun n’est ouvert, il reçoit la conversation et ses documents.",
      privacyLeaves6: "Écriture, sous Windows ou Linux : Google peut recevoir une demande de dictionnaire d’orthographe, pas votre texte.",
      privacyLeaves7: "Autorisation d’un module : le programme d’un module peut envoyer des données lui-même. Autorisez seulement ceux en qui vous avez confiance.",
      privacyLeaves8: "Ces services voient votre adresse IP, comme à toute visite, et suivent leurs propres politiques. Ils peuvent traiter des données hors du Québec et du Canada.",
      privacyAccountsHeading: "Google et Microsoft",
      privacyAccounts1: "Les connexions sont désactivées au départ, puis en lecture seule. Cocoon lit les courriels, les fichiers et les événements seulement pour faire ce que vous demandez. Ce qu’il lit est traité sur votre ordinateur; des passages peuvent rester dans la conversation, chiffrés, jusqu’à sa suppression.",
      privacyAccounts2: "L’utilisation et le transfert par Cocoon des informations reçues des API de Google respectent la politique sur les données des utilisateurs des services d’API de Google, y compris les exigences d’utilisation limitée. Les données de Google ou de Microsoft ne sont pas vendues, ne servent pas à la publicité et ne servent pas à entraîner des modèles d’IA.",
      privacyAccounts3: "Pour mettre fin à l’accès, déconnectez le compte dans Cocoon. Cocoon demande à Google de l’annuler. Microsoft n’offre pas ce moyen à ce type d’application : retirez donc aussi Cocoon sur la page de Microsoft.",
      privacyAccounts4: "Politique de Google",
      privacyAccounts5: "Accès à un compte Google",
      privacyAccounts6: "Accès à un compte Microsoft personnel",
      privacyAccounts7: "Accès à un compte Microsoft professionnel",
      privacyDeleteHeading: "Combien de temps, et comment supprimer",
      privacyDelete1: "Conversations et leurs documents de travail : jusqu’à ce que vous les supprimiez, sauf si vous choisissez 0, 30, 90 ou 365 jours dans les paramètres. Vous pouvez tout supprimer à tout moment. Ce que vous avez demandé à Cocoon de retenir reste jusqu’à ce que vous le supprimiez dans les paramètres, une ligne à la fois ou tout à la fois.",
      privacyDelete2: "Téléphone : l’accès se termine après 12 heures au plus, ou quand l’ordinateur est verrouillé.",
      privacyDelete3: "Copies des fichiers remplacés : pendant le temps choisi au même endroit, ou jusqu’à ce que vous les y supprimiez. Supprimer les conversations les laisse. Valeurs entrées pour configurer une connexion : jusqu’à ce que vous supprimiez le dossier de données de Cocoon.",
      privacyDelete4: "Quand vous retirez Cocoon, depuis ses paramètres ou avec le programme de désinstallation de Windows, il demande ce que devient ce que vous avez fait : le garder, le supprimer dans 90 jours ou le supprimer maintenant. Sauf si vous en décidez autrement, tout reste. Les 90 jours ne sont pas offerts sous Linux et ne comptent plus si vous rouvrez Cocoon. Si vous mettez vous-même l’application Mac à la corbeille, rien n’est demandé et tout reste. Pour tout effacer vous-même, supprimez « cocoon-state » dans le dossier de données d’application de votre compte. Les fichiers enregistrés ailleurs restent.",
      privacyDecisionsHeading: "Décisions automatisées",
      privacyDecisions1: "Cocoon propose des textes et des modifications; une personne les accepte ou les refuse. Il n’est pas fait pour décider du sort de personnes. Une organisation qui s’en sert pour préparer une telle décision garde ses propres obligations d’informer et de réviser.",
      privacyRightsHeading: "Vos droits",
      privacyRights1: "Ce que Cocoon garde est entre vos mains : vous pouvez le lire, le corriger, l’exporter et le supprimer sur votre ordinateur. Si une organisation utilise Cocoon avec des renseignements sur vous, adressez-vous à elle.",
      privacyRights2: "Pour ce que vous avez envoyé à Cocoon Lab, vous pouvez demander l’accès, la rectification ou la suppression, ou retirer votre consentement. La personne ayant la plus haute autorité chez Cocoon Lab est responsable de la protection des renseignements personnels. Vous pouvez aussi porter plainte à l’autorité de votre lieu de résidence.",
      privacyRights3: "Écrire à rashid@cocoonlab.ai",
      privacyRights4: "Commission d’accès à l’information (Québec)",
      privacyRights5: "Commissariat à la protection de la vie privée du Canada",
      privacySiteHeading: "Ce site",
      privacySite1: "Il ne dépose aucun témoin et ne fait aucun suivi. Votre navigateur garde votre langue et votre thème. L’hébergeur du site et GitHub, où se trouvent les programmes d’installation et le code source, reçoivent des données de connexion ordinaires, comme votre adresse IP.",
      privacySite2: "Toute modification de cet avis est datée ici. Une nouvelle utilisation de données sera annoncée avant de commencer.",

      footerSource: "Code source",
      footerReleases: "Versions",
      footerLicences: "Licences",
      footerCommunity: "Communauté",
      footerPrivacy: "Confidentialité et sécurité",
      footerTerms: "Conditions d’utilisation",
      footerAccessibility: "Accessibilité",

      termsDocTitle: "Utiliser Cocoon",
      termsDescription: "À quoi vous attendre de Cocoon : vos droits, les limites d’un assistant d’IA, la garantie et la responsabilité.",
      accessibilityDocTitle: "Accessibilité de Cocoon",
      accessibilityDescription: "Le but de Cocoon en accessibilité, ce qui a été vérifié, ce qui ne l’a pas été, et comment signaler un obstacle.",

      footerNote: "Cocoon est un logiciel gratuit et libre sous licence Apache-2.0. Ce site ne fait aucun suivi.",
      footerMarks: "Excel, Microsoft, Microsoft 365, PowerPoint, Windows et Word sont des marques du groupe Microsoft. Google Workspace est une marque de Google LLC. Apple, Mac et macOS sont des marques d’Apple Inc. Cocoon n’est ni affilié à ces entreprises ni approuvé par elles.",
    },
  };

  function readSaved(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function save(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      // Without storage the choice lasts as long as the page.
    }
  }

  /** The computer in use, or null where Cocoon is not installed: a phone, a tablet, Linux. */
  function detectPlatform() {
    const ua = (navigator.userAgent || "").toLowerCase();
    if (/android|iphone|ipad|ipod|linux/.test(ua)) return null;
    const isArm = /\barm64\b|aarch64/.test(ua);
    if (ua.includes("windows")) return isArm ? "windows-arm64" : "windows-x64";
    return "macos-arm64";
  }

  function firstLocale() {
    const saved = readSaved("cocoon-site-locale");
    if (saved === "fr" || saved === "en") return saved;
    return (navigator.language || "en").toLowerCase().startsWith("fr") ? "fr" : "en";
  }

  const detected = detectPlatform();
  let locale = firstLocale();
  let platform = detected || "macos-arm64";
  /** What is published. Null until it is read, or when it cannot be. */
  let manifest = null;

  const words = () => TRANSLATIONS[locale];
  /** An installer exists once its own build has given a checksum; until then its link would lead nowhere. */
  function isPublished(artifact) {
    return Boolean(artifact && artifact.sha256) && !String(artifact.buildStatus || "").startsWith("pending_");
  }

  function setText(id, text) {
    document.getElementById(id).textContent = text;
  }

  function applyTranslations() {
    const dict = words();
    document.documentElement.lang = locale;
    document.title = dict[document.body.dataset.title];
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = dict[el.dataset.i18n];
    });
    document.querySelectorAll("[data-i18n-label]").forEach((el) => {
      el.setAttribute("aria-label", dict[el.dataset.i18nLabel]);
    });
    document.querySelectorAll("[data-i18n-content]").forEach((el) => {
      el.setAttribute("content", dict[el.dataset.i18nContent]);
    });
    // Pages of long text hold both languages; one is shown.
    document.querySelectorAll("[data-locale]").forEach((el) => {
      el.hidden = el.dataset.locale !== locale;
    });
    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.lang === locale));
    });
    render();
  }

  function render() {
    renderHome();
    renderDownloads();
  }

  function renderHome() {
    const cta = document.getElementById("hero-download-cta");
    if (!cta) return;
    const dict = words();
    if (detected) {
      cta.textContent = detected.startsWith("macos") ? dict.heroCtaMac : dict.heroCtaWin;
      cta.setAttribute("href", `./download.html#${detected}`);
    }
    const note = document.getElementById("release-note");
    note.hidden = !manifest || Object.values(manifest.platforms).some(isPublished);
    if (manifest) note.textContent = dict.releasePending.replace("{version}", manifest.version);
  }

  function renderDownloads() {
    const link = document.getElementById("download-link");
    if (!link) return;
    const dict = words();
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.platform === platform));
    });
    setText("platform-requirement", platform.startsWith("macos") ? dict.requirementMac : dict.requirementWin);
    const installer = manifest && manifest.platforms[platform];
    const published = isPublished(installer);
    link.hidden = !published;
    document.getElementById("platform-pending").hidden = published;
    document.getElementById("verify").hidden = !published;
    if (!published) return;
    link.setAttribute("href", installer.downloadUrl);
    link.setAttribute("download", installer.filename);
    setText("installer-sha256", installer.sha256);
    setText("verify-command-code", installer.verifyCommand);
  }

  function loadManifest() {
    if (window.location.protocol === "file:") return;
    fetch("./release-manifest.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !data.platforms) return;
        manifest = data;
        render();
      })
      .catch(() => {
        // Then nothing is offered: the page says « not published yet ».
      });
  }

  function platformFromHash() {
    const wanted = window.location.hash.slice(1);
    if (PLATFORMS.includes(wanted)) platform = wanted;
  }

  function setUpTheme() {
    const btn = document.getElementById("theme-btn");
    const root = document.documentElement;
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const isDark = () => root.classList.contains("dark") || (system.matches && !root.classList.contains("light"));
    const show = () => btn.setAttribute("aria-pressed", String(isDark()));
    btn.addEventListener("click", () => {
      const next = isDark() ? "light" : "dark";
      root.classList.remove("light", "dark");
      root.classList.add(next);
      save("cocoon-site-theme", next);
      show();
    });
    system.addEventListener("change", show);
    show();
  }

  function init() {
    platformFromHash();
    window.addEventListener("hashchange", () => {
      platformFromHash();
      render();
    });
    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        locale = btn.dataset.lang;
        save("cocoon-site-locale", locale);
        applyTranslations();
      });
    });
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        platform = btn.dataset.platform;
        window.history.replaceState(null, "", `#${platform}`);
        renderDownloads();
      });
    });
    setUpTheme();
    applyTranslations();
    loadManifest();
  }

  // The script is deferred: the page is already there.
  init();
})();
