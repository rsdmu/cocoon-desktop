/* Cocoon public website: EN/FR words, light and dark, and the downloads read from the manifest. No dependency, no outside request. */
(function () {
  "use strict";

  const ALL_PLATFORMS = ["macos-arm64", "macos-x64", "windows-x64", "windows-arm64", "linux-x64", "linux-arm64"];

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
      indexDescription: "Free, open-source local AI for everyday work on Mac, Windows, and Linux. Letters, spreadsheets, slides and email, on your own computer.",
      heroHeading: "Say what you need. It is done on your computer.",
      heroLead: "Free, open-source local AI for everyday work on Mac, Windows, and Linux. It proposes, you decide. No account, no subscription.",
      heroCtaDefault: "Download Cocoon",
      heroCtaMac: "Download Cocoon for Mac",
      heroCtaWin: "Download Cocoon for Windows",
      heroCtaLinux: "Download Cocoon for Linux",
      heroSwitchOs: "Other platforms and sizes",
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
      step1Desc: "Choose the size that suits the memory of your computer.",
      step2Title: "Install",
      step2Desc: "Everything is in the installer. After that, no connection is needed.",
      step3Title: "Pick a file or example",
      step3Desc: "Open one of your documents, or try with an example.",
      step4Title: "Save your finished work",
      step4Desc: "Review the changes, accept the ones you want, and save.",

      downloadTitle: "Download Cocoon",
      downloadDescription: "Cocoon for Mac, Windows and Linux in three sizes, for computers with 8, 16 or 24 GB of memory and more. Free and open source.",
      downloadLead: "Choose your computer, then the size that suits its memory. No sign-up.",
      platformHeading: "Your computer",
      platformMacArmTab: "Mac (Apple Silicon)",
      platformMacIntelTab: "Mac (Intel)",
      platformWinX64Tab: "Windows (x64)",
      platformWinArmTab: "Windows (ARM64)",
      platformLinuxX64Tab: "Linux (x64)",
      platformLinuxArmTab: "Linux (ARM64)",
      pendingTitle: "Not published yet",
      pendingBody: "The installers for this computer are still being prepared. The source code is available now.",
      sourceAct: "Get the source code",
      sizesHeading: "Sizes",
      allFeaturesBanner: "All three sizes include every feature. No paywalls. None needs a graphics card, but without one an answer can take several minutes.",
      sizeNoteSummary: "How a size adapts to your computer",
      sizeNote: "Cocoon uses a more precise version when there is memory to spare. Large reads part of its data from the SSD when needed, so it takes less memory and more disk space.",
      tierSmallDesc: "For letters, email and short documents.",
      tierMediumDesc: "For longer reports, spreadsheets and several files at once.",
      tierLargeDesc: "For the most demanding work. An SSD is strongly recommended.",
      specDownloadSize: "Download, estimated",
      specInstalledSize: "Disk space",
      memoryOf: "{size} of memory",
      checksumSummary: "Checksums and build details",
      downloadArtifactBtn: "Download",
      verifyHeading: "Check your download",
      verifyBody: "Compare the checksum of the file with the one published under its size. This command shows it:",
      needHelpLink: "Installing and first steps",

      helpTitle: "Help",
      helpDocTitle: "Help: install and use Cocoon",
      helpDescription: "Install Cocoon, do a first task, choose a size, use the Word pane, a phone, connections and plugins, and stay in control of your files.",
      helpLead: "Install Cocoon, get a first result, and stay in control of your files.",
      tocLabel: "Help topics",
      helpInstallHeading: "Installing",
      helpInstallMac: "Mac (Apple Silicon & Intel): open the .dmg file and drag Cocoon into Applications.",
      helpInstallWin: "Windows (x64 & ARM64): run the setup file. It installs for your user only, without administrator rights.",
      helpInstallLinux: "Linux (x64 & ARM64): extract the .tar.gz file and open the cocoon program inside.",
      helpInstallOffline: "No connection is needed after the download.",
      helpFirstTaskHeading: "Your first task",
      helpFirstStep1: "Open Cocoon and choose English or Français.",
      helpFirstStep2: "Say what you need, open a file, or try an example.",
      helpFirstStep3: "The document opens. What you ask for next is written under it, and Cocoon marks its changes in the text.",
      helpFirstStep4: "Accept or reject each change, then save.",
      helpSizesHeading: "Choosing a size",
      helpSizesBody: "All three sizes do the same tasks. Choose with the memory of your computer.",
      helpSizeSmall: "Small (8 GB RAM): the smallest download, for most laptops.",
      helpSizeMedium: "Medium (16 GB RAM): for longer reports, spreadsheets and several files at once.",
      helpSizeLarge: "Large (24 GB+ RAM): for the most demanding work. Part of its data stays on the disk until it is needed.",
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
      indexDescription: "IA locale, gratuite et libre pour le travail quotidien sur Mac, Windows et Linux. Lettres, tableaux, diapositives et courriels, sur votre ordinateur.",
      heroHeading: "Dites ce qu’il vous faut. Tout se fait sur votre ordinateur.",
      heroLead: "IA locale, gratuite et libre pour le travail quotidien sur Mac, Windows et Linux. Cocoon propose, vous décidez. Sans compte ni abonnement.",
      heroCtaDefault: "Télécharger Cocoon",
      heroCtaMac: "Télécharger Cocoon pour Mac",
      heroCtaWin: "Télécharger Cocoon pour Windows",
      heroCtaLinux: "Télécharger Cocoon pour Linux",
      heroSwitchOs: "Autres plateformes et formats",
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
      step1Desc: "Choisissez le format qui convient à la mémoire de votre ordinateur.",
      step2Title: "Installer",
      step2Desc: "Tout est dans l’installateur. Ensuite, aucune connexion n’est nécessaire.",
      step3Title: "Choisir un fichier ou un exemple",
      step3Desc: "Ouvrez un de vos documents, ou essayez avec un exemple.",
      step4Title: "Enregistrer votre travail",
      step4Desc: "Revoyez les modifications, acceptez celles que vous voulez et enregistrez.",

      downloadTitle: "Télécharger Cocoon",
      downloadDescription: "Cocoon pour Mac, Windows et Linux en trois formats, pour les ordinateurs de 8, 16 ou 24 Go de mémoire et plus. Gratuit et libre.",
      downloadLead: "Choisissez votre ordinateur, puis le format qui convient à sa mémoire. Sans inscription.",
      platformHeading: "Votre ordinateur",
      platformMacArmTab: "Mac (Apple Silicon)",
      platformMacIntelTab: "Mac (Intel)",
      platformWinX64Tab: "Windows (x64)",
      platformWinArmTab: "Windows (ARM64)",
      platformLinuxX64Tab: "Linux (x64)",
      platformLinuxArmTab: "Linux (ARM64)",
      pendingTitle: "Pas encore publié",
      pendingBody: "Les installateurs pour cet ordinateur sont encore en préparation. Le code source est disponible dès maintenant.",
      sourceAct: "Obtenir le code source",
      sizesHeading: "Formats",
      allFeaturesBanner: "Les trois formats incluent toutes les fonctions. Rien n’est payant. Aucun n’a besoin d’une carte graphique, mais sans elle une réponse peut prendre plusieurs minutes.",
      sizeNoteSummary: "Comment un format s’adapte à votre ordinateur",
      sizeNote: "Cocoon choisit une précision supérieure quand la mémoire le permet. Grand lit une partie de ses données sur le disque SSD au besoin : il prend moins de mémoire et plus d’espace disque.",
      tierSmallDesc: "Pour les lettres, les courriels et les documents courts.",
      tierMediumDesc: "Pour les longs rapports, les chiffriers et plusieurs fichiers à la fois.",
      tierLargeDesc: "Pour le travail le plus exigeant. Un disque SSD est fortement recommandé.",
      specDownloadSize: "Téléchargement, estimé",
      specInstalledSize: "Espace disque",
      memoryOf: "{size} de mémoire",
      checksumSummary: "Empreintes et détails techniques",
      downloadArtifactBtn: "Télécharger",
      verifyHeading: "Vérifier votre téléchargement",
      verifyBody: "Comparez l’empreinte du fichier avec celle publiée sous son format. Cette commande l’affiche :",
      needHelpLink: "Installation et premiers pas",

      helpTitle: "Aide",
      helpDocTitle: "Aide : installer et utiliser Cocoon",
      helpDescription: "Installer Cocoon, faire une première tâche, choisir un format, utiliser le volet Word, un téléphone, les connexions et les modules, et garder le contrôle de vos fichiers.",
      helpLead: "Installez Cocoon, obtenez un premier résultat et gardez le contrôle de vos fichiers.",
      tocLabel: "Sujets d’aide",
      helpInstallHeading: "Installation",
      helpInstallMac: "Mac (Apple Silicon et Intel) : ouvrez le fichier .dmg et glissez Cocoon dans Applications.",
      helpInstallWin: "Windows (x64 et ARM64) : lancez le fichier d’installation. Il installe Cocoon pour votre compte seulement, sans droits d’administrateur.",
      helpInstallLinux: "Linux (x64 et ARM64) : extrayez le fichier .tar.gz et ouvrez le programme cocoon qu’il contient.",
      helpInstallOffline: "Aucune connexion n’est nécessaire après le téléchargement.",
      helpFirstTaskHeading: "Votre première tâche",
      helpFirstStep1: "Ouvrez Cocoon et choisissez Français ou English.",
      helpFirstStep2: "Dites ce qu’il vous faut, ouvrez un fichier ou essayez un exemple.",
      helpFirstStep3: "Le document s’ouvre. Vos demandes suivantes s’écrivent dessous, et Cocoon marque ses modifications dans le texte.",
      helpFirstStep4: "Acceptez ou refusez chaque modification, puis enregistrez.",
      helpSizesHeading: "Choisir un format",
      helpSizesBody: "Les trois formats font les mêmes tâches. Choisissez selon la mémoire de votre ordinateur.",
      helpSizeSmall: "Petit (8 Go de mémoire) : le plus petit téléchargement, pour la plupart des portables.",
      helpSizeMedium: "Moyen (16 Go de mémoire) : pour les longs rapports, les chiffriers et plusieurs fichiers à la fois.",
      helpSizeLarge: "Grand (24 Go de mémoire et plus) : pour le travail le plus exigeant. Une partie de ses données reste sur le disque SSD jusqu’à ce qu’elle soit utile.",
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

  function makeFallbackArtifacts(tierId, baseDl, baseInst) {
    return {
      "macos-arm64": {
        filename: `Cocoon-${tierId}-macos-arm64.dmg`,
        downloadUrl: `./releases/0.2.0/Cocoon-${tierId}-macos-arm64.dmg`,
        downloadBytes: baseDl,
        installedBytes: baseInst,
        sha256: null,
        buildStatus: "pending_macos_arm64_host_build",
      },
      "macos-x64": {
        filename: `Cocoon-${tierId}-macos-x64.dmg`,
        downloadUrl: `./releases/0.2.0/Cocoon-${tierId}-macos-x64.dmg`,
        downloadBytes: baseDl - 20_000_000,
        installedBytes: baseInst - 20_000_000,
        sha256: null,
        buildStatus: "pending_macos_x64_host_build",
      },
      "windows-x64": {
        filename: `Cocoon-${tierId}-win32-x64-setup.exe`,
        downloadUrl: `./releases/0.2.0/Cocoon-${tierId}-win32-x64-setup.exe`,
        downloadBytes: baseDl + 20_000_000,
        installedBytes: baseInst + 20_000_000,
        sha256: null,
        buildStatus: "pending_windows_host_build",
      },
      "windows-arm64": {
        filename: `Cocoon-${tierId}-win32-arm64-setup.exe`,
        downloadUrl: `./releases/0.2.0/Cocoon-${tierId}-win32-arm64-setup.exe`,
        downloadBytes: baseDl,
        installedBytes: baseInst,
        sha256: null,
        buildStatus: "pending_windows_arm64_host_build",
      },
      "linux-x64": {
        filename: `Cocoon-${tierId}-linux-x64.tar.gz`,
        downloadUrl: `./releases/0.2.0/Cocoon-${tierId}-linux-x64.tar.gz`,
        downloadBytes: baseDl - 10_000_000,
        installedBytes: baseInst - 20_000_000,
        sha256: null,
        buildStatus: "pending_linux_x64_host_build",
      },
      "linux-arm64": {
        filename: `Cocoon-${tierId}-linux-arm64.tar.gz`,
        downloadUrl: `./releases/0.2.0/Cocoon-${tierId}-linux-arm64.tar.gz`,
        downloadBytes: baseDl - 20_000_000,
        installedBytes: baseInst - 30_000_000,
        sha256: null,
        buildStatus: "pending_linux_arm64_host_build",
      },
    };
  }

  // For a page opened from the disk, where the manifest cannot be fetched. Same values as release-manifest.json.
  const FALLBACK_MANIFEST = {
    version: "0.2.0",
    platforms: {
      "macos-arm64": {
        minimumOsEn: "macOS 14 Sonoma or newer on Apple Silicon (M1, M2, M3, M4)",
        minimumOsFr: "macOS 14 Sonoma ou plus récent sur Apple Silicon (M1, M2, M3, M4)",
        runtimeArchiveSha256: "2aabc6be47f7287c30c734c6af2118a765b8e1db17bde84af3a34c134561d84b",
        buildStatusLabelEn: "Runtime & offline staging verified on Apple Silicon; v0.2.0 signed DMG pending release host build",
        buildStatusLabelFr: "Moteur et empaquetage hors ligne vérifiés sur Apple Silicon ; DMG signé v0.2.0 en attente de compilation finale",
        verifyCommand: "shasum -a 256 <filename>",
      },
      "macos-x64": {
        minimumOsEn: "macOS 13 Ventura or newer on Intel 64-bit Mac (CPU runtime)",
        minimumOsFr: "macOS 13 Ventura ou plus récent sur Mac Intel 64 bits (CPU)",
        runtimeArchiveSha256: "bae9cd399cb4d676a85c736edbc7c0ef4e186a5be615efd0b8d17bdaaff04b86",
        buildStatusLabelEn: "Pending native Intel macOS x64 host build & qualification",
        buildStatusLabelFr: "En attente de compilation et qualification natives Mac Intel x64",
        verifyCommand: "shasum -a 256 <filename>",
      },
      "windows-x64": {
        minimumOsEn: "Windows 11 64-bit (x64 AVX2/CPU fallback) — per-user installer",
        minimumOsFr: "Windows 11 64 bits (x64 AVX2/repli CPU) — installateur par utilisateur",
        runtimeArchiveSha256: "5d91f747a77f5418ba825ec7f6b7a51c31fdbada720a51ad6ba3c3982525fbef",
        buildStatusLabelEn: "Pending native Windows x64 host build",
        buildStatusLabelFr: "En attente de compilation native Windows x64",
        verifyCommand: "Get-FileHash <filename> -Algorithm SHA256",
      },
      "windows-arm64": {
        minimumOsEn: "Windows 11 ARM64 (CPU runtime) — per-user installer",
        minimumOsFr: "Windows 11 ARM64 (CPU) — installateur par utilisateur",
        runtimeArchiveSha256: "ce9979d10ef19cda45ffcec16fe32ccb390ab25b3316ddf2ccf4246cbbd12c98",
        buildStatusLabelEn: "Pending native Windows ARM64 host build & qualification",
        buildStatusLabelFr: "En attente de compilation et qualification natives Windows ARM64",
        verifyCommand: "Get-FileHash <filename> -Algorithm SHA256",
      },
      "linux-x64": {
        minimumOsEn: "Ubuntu 22.04+ / Debian / Fedora (x86_64 CPU runtime, portable .tar.gz)",
        minimumOsFr: "Ubuntu 22.04+ / Debian / Fedora (CPU x86_64, archive portable .tar.gz)",
        runtimeArchiveSha256: "9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b",
        buildStatusLabelEn: "Pending native Linux x64 host build & qualification",
        buildStatusLabelFr: "En attente de compilation et qualification natives Linux x64",
        verifyCommand: "sha256sum <filename>",
      },
      "linux-arm64": {
        minimumOsEn: "Ubuntu 22.04+ / Debian / Fedora (aarch64 CPU runtime, portable .tar.gz)",
        minimumOsFr: "Ubuntu 22.04+ / Debian / Fedora (CPU aarch64, archive portable .tar.gz)",
        runtimeArchiveSha256: "3e4742f96a224d3e28f5eddb9e35dbe69927e63f9abde50fd42231038c4e237d",
        buildStatusLabelEn: "Pending native Linux ARM64 host build & qualification",
        buildStatusLabelFr: "En attente de compilation et qualification natives Linux ARM64",
        verifyCommand: "sha256sum <filename>",
      },
    },
    tiers: [
      {
        id: "small",
        nameEn: "Small",
        nameFr: "Petit",
        targetRamGb: 8,
        testedHardwareEn: "CPU-only verified on Apple Silicon (Nanbeige4.3-3B Apache-2.0, ~4.2 GB runtime RAM); Intel Mac, Windows, and Linux host builds pending native hardware qualification.",
        testedHardwareFr: "Vérifié sur CPU Apple Silicon (Nanbeige4.3-3B Apache-2.0, ~4,2 Go RAM) ; Mac Intel, Windows et Linux en attente de qualification matérielle native.",
        modelSha256: "13e6af49c47760a4f05cb438ca6d0828ff351f937e9f3fd78ae87a54b23c67d8",
        pleSha256: null,
        artifacts: makeFallbackArtifacts("small", 3_120_000_000, 3_480_000_000),
      },
      {
        id: "medium",
        nameEn: "Medium",
        nameFr: "Moyen",
        targetRamGb: 16,
        testedHardwareEn: "Designed for 16 GB RAM computers (~11.4 GB runtime RAM, Inkling-2-Mini Apache-2.0); cross-platform host installer qualification in progress.",
        testedHardwareFr: "Conçu pour ordinateurs 16 Go de RAM (~11,4 Go en exécution, Inkling-2-Mini Apache-2.0) ; qualification multiplateforme des installateurs en cours.",
        modelSha256: "df264db473adf61660f1968726646a73599e295e882d6a120f675363bd8179e0",
        pleSha256: null,
        artifacts: makeFallbackArtifacts("medium", 10_120_000_000, 10_480_000_000),
      },
      {
        id: "large",
        nameEn: "Large",
        nameFr: "Grand",
        targetRamGb: 24,
        testedHardwareEn: "SSD strongly recommended for lazy SSD lookup shard loading (Qwen4-35B-A3B Apache-2.0); cross-platform host installer qualification in progress.",
        testedHardwareFr: "SSD fortement recommandé pour le chargement paresseux du fichier auxiliaire (Qwen4-35B-A3B Apache-2.0) ; qualification multiplateforme en cours.",
        modelSha256: "6c9edd5ee7913f23bb57160408b0f9c7acf9d92354b84dcaba7bdbc0a0e5b033",
        pleSha256: "537fac733dd303202d4d13e517fd27eb0726b4e6452a45ae6540fa5db067ba0e",
        artifacts: makeFallbackArtifacts("large", 37_630_000_000, 37_980_000_000),
      },
    ],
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

  /** The computer in use, or null on a phone or a tablet: Cocoon is not installed there. */
  function detectPlatform() {
    const ua = (navigator.userAgent || "").toLowerCase();
    if (/android|iphone|ipad|ipod/.test(ua)) return null;
    const isArm = /\barm64\b|aarch64/.test(ua);
    if (ua.includes("windows")) return isArm ? "windows-arm64" : "windows-x64";
    if (ua.includes("linux")) return isArm ? "linux-arm64" : "linux-x64";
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
  let manifest = FALLBACK_MANIFEST;

  const words = () => TRANSLATIONS[locale];
  /** The text of a manifest entry in the language of the page: `nameEn`, `nameFr`. */
  const local = (entry, name) => entry[name + (locale === "fr" ? "Fr" : "En")] || "";

  function formatGigabytes(bytes) {
    const gb = (bytes / 1e9).toFixed(2);
    return locale === "fr" ? `${gb.replace(".", ",")}\u00a0Go` : `${gb} GB`;
  }

  /** An installer exists once its own build has given a checksum; until then its link would lead nowhere. */
  function isPublished(artifact) {
    return Boolean(artifact && artifact.sha256) && !String(artifact.buildStatus || "").startsWith("pending_");
  }

  function setText(root, selector, text) {
    const el = root.querySelector(selector);
    if (el) el.textContent = text;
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
      const system = detected.split("-")[0];
      cta.textContent = { macos: dict.heroCtaMac, windows: dict.heroCtaWin, linux: dict.heroCtaLinux }[system];
      cta.setAttribute("href", `./download.html#${detected}`);
    }
    const note = document.getElementById("release-note");
    note.hidden = manifest.tiers.some((tier) => Object.values(tier.artifacts).some(isPublished));
    note.textContent = dict.releasePending.replace("{version}", manifest.version);
  }

  function checksumLines(tier, artifact, platformInfo) {
    const lines = [artifact.filename];
    lines.push(isPublished(artifact) ? `Installer SHA-256: ${artifact.sha256}` : local(platformInfo, "buildStatusLabel"));
    if (tier.modelSha256) lines.push(`Model SHA-256: ${tier.modelSha256}`);
    if (tier.pleSha256) lines.push(`SSD data SHA-256: ${tier.pleSha256}`);
    if (platformInfo.runtimeArchiveSha256) lines.push(`Runtime SHA-256: ${platformInfo.runtimeArchiveSha256}`);
    return lines.join("\n");
  }

  function renderTier(card, tier, platformInfo, anyPublished) {
    const dict = words();
    const artifact = tier.artifacts[platform];
    const published = isPublished(artifact);
    const memory = `${tier.targetRamGb}${locale === "fr" ? "\u00a0Go" : " GB"}${tier.id === "large" ? "+" : ""}`;
    setText(card, "[data-tier-name]", local(tier, "name"));
    setText(card, "[data-tier-ram]", dict.memoryOf.replace("{size}", memory));
    setText(card, "[data-tier-download-size]", formatGigabytes(artifact.downloadBytes));
    setText(card, "[data-tier-installed-size]", formatGigabytes(artifact.installedBytes));
    setText(card, "[data-tier-hardware]", local(tier, "testedHardware"));
    setText(card, "[data-tier-sha256]", checksumLines(tier, artifact, platformInfo));

    const link = card.querySelector("[data-tier-download-link]");
    link.hidden = !published;
    link.setAttribute("href", artifact.downloadUrl);
    link.setAttribute("download", artifact.filename);
    link.textContent = `${dict.downloadArtifactBtn} (${local(tier, "name")})`;
    // When no size is published, it is said once, above.
    card.querySelector("[data-tier-pending]").hidden = published || !anyPublished;
  }

  function renderDownloads() {
    const container = document.getElementById("tier-cards-container");
    if (!container) return;
    const platformInfo = manifest.platforms[platform];
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.platform === platform));
    });
    setText(document, "#platform-requirement", local(platformInfo, "minimumOs"));
    setText(document, "#verify-command-code", platformInfo.verifyCommand);
    const anyPublished = manifest.tiers.some((tier) => isPublished(tier.artifacts[platform]));
    document.getElementById("platform-pending").hidden = anyPublished;
    document.getElementById("verify").hidden = !anyPublished;
    container.querySelectorAll("[data-tier-card]").forEach((card) => {
      const tier = manifest.tiers.find((entry) => entry.id === card.dataset.tierCard);
      if (tier) renderTier(card, tier, platformInfo, anyPublished);
    });
  }

  function loadManifest() {
    if (window.location.protocol === "file:") return;
    fetch("./release-manifest.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !Array.isArray(data.tiers) || !data.platforms) return;
        manifest = data;
        render();
      })
      .catch(() => {
        // The values written in this file stay on the page.
      });
  }

  function platformFromHash() {
    const wanted = window.location.hash.slice(1);
    if (ALL_PLATFORMS.includes(wanted)) platform = wanted;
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
