/* Cocoon Public Website — Zero-dependency offline-safe EN/FR localization & 6-platform manifest loader */
(function () {
  "use strict";

  const ALL_PLATFORMS = [
    "macos-arm64",
    "macos-x64",
    "windows-x64",
    "windows-arm64",
    "linux-x64",
    "linux-arm64",
  ];

  const TRANSLATIONS = {
    en: {
      skipToMain: "Skip to main content",
      navDownload: "Download",
      navWhatItDoes: "What it does",
      navHelp: "Help",

      heroEyebrow: "Free & Open Source · Apache-2.0",
      heroHeading: "Private, offline AI for everyday work on Mac, Windows, and Linux.",
      heroLead:
        "Free, open-source local AI for everyday work on Mac, Windows, and Linux — private, offline, no account or subscription.",
      heroCtaDefault: "Download Cocoon",
      heroCtaMac: "Download Cocoon for Mac",
      heroCtaWin: "Download Cocoon for Windows",
      heroCtaLinux: "Download Cocoon for Linux",
      heroChooseSize: "Compare Small, Medium & Large",
      heroSwitchOs: "Switch platform (Mac / Windows / Linux)",
      trustOffline: "Works 100% offline",
      trustNoAccount: "No account or subscription",
      trustOpenSource: "Open source (Apache-2.0)",
      trustReversible: "Preview & Undo before saving",
      trustPlatforms: "Mac, Windows & Linux",

      tasksHeading: "Everyday tasks, done privately on your computer",
      tasksIntro:
        "Cocoon opens your files only when you choose them, drafts clean results offline, and always lets you preview and undo changes.",
      taskEmailTitle: "Email",
      taskEmailDesc:
        "Summarize long threads, draft clear replies, and export ready-to-send .eml files. Nothing is sent without your explicit approval.",
      taskWordTitle: "Word documents (.docx)",
      taskWordDesc:
        "Draft letters and reports or revise existing Word files while preserving formatting, keeping a recoverable backup every time.",
      taskExcelTitle: "Excel spreadsheets (.xlsx)",
      taskExcelDesc:
        "Inspect tables, check formulas, build clean charts, and create plain-language budget summaries without uploading financial data.",
      taskPptTitle: "PowerPoint decks (.pptx)",
      taskPptDesc:
        "Create structured slides from templates, summarize briefings, and prepare speaking notes cleanly offline.",
      taskDocsTitle: "PDF, scanned pages (OCR) & local search",
      taskDocsDesc:
        "Read PDFs and English/French scans offline and search approved folders with verifiable page and line citations.",

      stepsHeading: "From download to finished work in four simple steps",
      step1Title: "Download",
      step1Desc:
        "Pick Small (8 GB), Medium (16 GB), or Large (24 GB+) for Mac, Windows, or Linux — no registration or checkout.",
      step2Title: "Install",
      step2Desc:
        "Run the offline installer or cross-platform installer CLI. Cocoon automatically picks the best precision for your RAM.",
      step3Title: "Pick a file or example",
      step3Desc:
        "Choose English or Français, open a document, or click a built-in example to try right away.",
      step4Title: "Save your finished work",
      step4Desc:
        "Review the preview and citations, save with automatic backup, or undo in one click.",

      downloadTitle: "Download Cocoon",
      downloadLead:
        "Choose your platform (Mac, Windows, or Linux) and memory tier below. Every download is free, open-source, and works offline with no sign-up or hidden charges.",
      allFeaturesBanner:
        "All three sizes include every feature. No paywalls. Cocoon automatically selects higher precision when extra RAM permits, and Large (24 GB+ RAM) uses lazy SSD loading so it runs smoothly without needing 40+ GB of RAM.",
      platformMacArmTab: "Mac (Apple Silicon)",
      platformMacIntelTab: "Mac (Intel x64)",
      platformWinX64Tab: "Windows (x64)",
      platformWinArmTab: "Windows (ARM64)",
      platformLinuxX64Tab: "Linux (x64)",
      platformLinuxArmTab: "Linux (ARM64)",
      hardwareNote:
        "Build & qualification honesty: pinned runtime archives and Apache-2.0 model checksums are verified for all 6 platforms. Installer SHA-256 checksums are published only after each native host build finishes (never faked).",
      specDownloadSize: "Estimated offline download",
      specInstalledSize: "Installed disk space",
      specTargetRam: "Recommended RAM",
      specCpuCapable: "CPU-only capable",
      specYes: "Yes",
      checksumSummary: "Verify SHA-256 & build status",
      downloadArtifactBtn: "Direct download",
      verifyHeading: "How to verify your download or install from source",
      verifyBody:
        "After downloading, verify the SHA-256 checksum locally before installing, or use Cocoon's cross-platform installer CLI to automatically detect your RAM/SSD and download verified files with resumable SHA-256 checks.",
      needHelpLink: "Read the 2-minute Quick Start guide →",

      helpTitle: "Cocoon Help & Quick Start",
      helpLead:
        "Plain-language guidance for installing offline on Mac, Windows, or Linux, getting your first result in two minutes, and staying in control of your files.",
      tocInstall: "Installing offline",
      tocFirstTask: "First task in 2 minutes",
      tocSizes: "Small vs Medium vs Large",
      tocPrivacy: "Privacy & file permissions",
      tocUndo: "Recovering previous versions",
      tocConnections: "Optional connections",

      helpInstallHeading: "1. Installing offline on Mac, Windows & Linux",
      helpInstallMac:
        "Mac (Apple Silicon & Intel): Open the downloaded .dmg file and drag Cocoon into Applications. No internet connection is required after download.",
      helpInstallWin:
        "Windows (x64 & ARM64): Run Cocoon-<size>-win32-<arch>-setup.exe. It installs per-user without administrator privileges and leaves your documents untouched on uninstall.",
      helpInstallLinux:
        "Linux (x64 & ARM64): Extract Cocoon-<size>-linux-<arch>.tar.gz and launch ./cocoon. You can also run packaging/install_or_update.py to verify hardware and update local models independently of app releases.",

      helpFirstTaskHeading: "2. Your first task in 2 minutes",
      helpFirstStep1: "Open Cocoon and select English or Français.",
      helpFirstStep2: "Click Try an example (or Choose files to select your own document).",
      helpFirstStep3: "Review the non-destructive preview, citations, and any proposed changes.",
      helpFirstStep4: "Click Save / Apply to write your finished file with an automatic backup.",

      helpSizesHeading: "3. Choosing Small vs Medium vs Large",
      helpSizesBody:
        "All three sizes include every Cocoon feature — Email, Word, Excel, PowerPoint, PDF/OCR, and local search. Pick based on your computer's memory; Cocoon automatically upgrades to higher precision whenever extra RAM permits:",
      helpSizeSmall:
        "Small (8 GB RAM): Fastest startup and smallest download for everyday laptops (automatically upgrades precision on 12–14 GB RAM).",
      helpSizeMedium:
        "Medium (16 GB RAM): Balanced reasoning for multi-file summaries, spreadsheets, and longer reports (automatically upgrades precision on 20–28 GB RAM).",
      helpSizeLarge:
        "Large (24 GB+ RAM): Highest local reasoning depth using lazy SSD loading so the auxiliary lookup file streams from your SSD without filling RAM (automatically upgrades precision on 32–48 GB+ workstations).",

      helpPrivacyHeading: "4. How privacy & file permissions work",
      helpPrivacyBody:
        "Cocoon is offline-first and includes zero telemetry, zero analytics, and zero accounts. Cocoon can only read files you explicitly pick or folders you explicitly allow, and you can revoke any folder in one click.",

      helpUndoHeading: "5. Recovering previous file versions",
      helpUndoBody:
        "Before Cocoon updates an existing file, it checks that the file has not changed externally and saves a recoverable backup snapshot. Click Undo (Restore previous version) right after saving to revert cleanly.",

      helpConnectionsHeading: "6. Optional email & cloud connections",
      helpConnectionsBody:
        "Cocoon works completely offline without connecting any online account. Optional Google Workspace, Microsoft 365, and Web Browser connections start disconnected and read-only. Sending emails, uploading, sharing, deleting, or submitting forms always pauses for your explicit approval.",

      footerSource: "Source code",
      footerReleases: "Releases",
      footerLicences: "Licences",
      footerCommunity: "Community",
      footerPrivacy: "Privacy & Security",
      footerNote: "Cocoon is free, open-source software released under Apache-2.0. Zero tracking.",
    },
    fr: {
      skipToMain: "Aller au contenu principal",
      navDownload: "Télécharger",
      navWhatItDoes: "Ce que fait Cocoon",
      navHelp: "Aide",

      heroEyebrow: "Gratuit et libre · Apache-2.0",
      heroHeading: "L'IA locale et privée pour le travail quotidien sur Mac, Windows et Linux.",
      heroLead:
        "IA locale gratuite et libre pour le travail quotidien sur Mac, Windows et Linux — privée, hors ligne, sans compte ni abonnement.",
      heroCtaDefault: "Télécharger Cocoon",
      heroCtaMac: "Télécharger Cocoon pour Mac",
      heroCtaWin: "Télécharger Cocoon pour Windows",
      heroCtaLinux: "Télécharger Cocoon pour Linux",
      heroChooseSize: "Comparer Petit, Moyen et Grand",
      heroSwitchOs: "Changer de plateforme (Mac / Windows / Linux)",
      trustOffline: "Fonctionne 100 % hors ligne",
      trustNoAccount: "Sans compte ni abonnement",
      trustOpenSource: "Logiciel libre (Apache-2.0)",
      trustReversible: "Aperçu et annulation avant enregistrement",
      trustPlatforms: "Mac, Windows et Linux",

      tasksHeading: "Les tâches du quotidien, traitées en toute confidentialité sur votre ordinateur",
      tasksIntro:
        "Cocoon lit uniquement les fichiers que vous choisissez, prépare des résultats clairs hors ligne et permet toujours de prévisualiser et d'annuler.",
      taskEmailTitle: "Courriel",
      taskEmailDesc:
        "Résumez de longs fils, rédigez des réponses claires et exportez des fichiers .eml prêts à envoyer. Rien n'est envoyé sans votre approbation explicite.",
      taskWordTitle: "Documents Word (.docx)",
      taskWordDesc:
        "Rédigez des lettres et rapports ou révisez des fichiers Word existants en préservant la mise en forme, avec sauvegarde récupérable à chaque modification.",
      taskExcelTitle: "Chiffriers Excel (.xlsx)",
      taskExcelDesc:
        "Inspectez vos tableaux, vérifiez les formules, créez des graphiques et résumez un budget sans jamais envoyer vos données financières en ligne.",
      taskPptTitle: "Présentations PowerPoint (.pptx)",
      taskPptDesc:
        "Créez des diapositives structurées à partir de modèles, résumez un dossier et préparez vos notes d'allocution hors ligne.",
      taskDocsTitle: "PDF, pages numérisées (OCR) et recherche locale",
      taskDocsDesc:
        "Lisez des PDF et des documents numérisés en français ou en anglais hors ligne et recherchez vos dossiers autorisés avec citations de page et de ligne.",

      stepsHeading: "Du téléchargement au document final en quatre étapes simples",
      step1Title: "Télécharger",
      step1Desc:
        "Choisissez Petit (8 Go), Moyen (16 Go) ou Grand (24 Go+) pour Mac, Windows ou Linux — sans inscription ni paiement.",
      step2Title: "Installer",
      step2Desc:
        "Lancez l'installateur hors ligne ou l'outil en ligne de commande multiplateforme. Cocoon choisit automatiquement la précision adaptée à votre RAM.",
      step3Title: "Choisir un fichier ou un exemple",
      step3Desc:
        "Sélectionnez Français ou English, ouvrez un document ou cliquez sur un exemple intégré.",
      step4Title: "Enregistrer votre travail",
      step4Desc:
        "Vérifiez l'aperçu et les citations, enregistrez avec copie de sauvegarde ou annulez en un clic.",

      downloadTitle: "Télécharger Cocoon",
      downloadLead:
        "Choisissez votre plateforme (Mac, Windows ou Linux) et le format adapté à votre mémoire vive. Chaque téléchargement est gratuit, libre et hors ligne, sans inscription ni frais cachés.",
      allFeaturesBanner:
        "Les trois formats incluent toutes les fonctionnalités. Aucun mur payant. Cocoon choisit automatiquement une précision supérieure lorsque la RAM disponible le permet, et Grand (24 Go+ RAM) utilise le chargement paresseux depuis SSD.",
      platformMacArmTab: "Mac (Apple Silicon)",
      platformMacIntelTab: "Mac (Intel x64)",
      platformWinX64Tab: "Windows (x64)",
      platformWinArmTab: "Windows (ARM64)",
      platformLinuxX64Tab: "Linux (x64)",
      platformLinuxArmTab: "Linux (ARM64)",
      hardwareNote:
        "Transparence de compilation et qualification : les empreintes SHA-256 du moteur et des modèles Apache-2.0 sont vérifiées pour les 6 plateformes. Les empreintes d'installateurs ne sont publiées qu'après compilation native (jamais simulées).",
      specDownloadSize: "Téléchargement hors ligne estimé",
      specInstalledSize: "Espace disque installé",
      specTargetRam: "Mémoire vive recommandée",
      specCpuCapable: "Fonctionne sur CPU seul",
      specYes: "Oui",
      checksumSummary: "Vérifier SHA-256 et état de compilation",
      downloadArtifactBtn: "Téléchargement direct",
      verifyHeading: "Vérifier votre téléchargement ou installer depuis les sources",
      verifyBody:
        "Après le téléchargement, vérifiez l'empreinte SHA-256 localement avant l'installation, ou utilisez l'outil multiplateforme Cocoon pour détecter votre RAM/SSD et télécharger des fichiers vérifiés avec reprise.",
      needHelpLink: "Lire le guide de démarrage en 2 minutes →",

      helpTitle: "Aide et démarrage rapide Cocoon",
      helpLead:
        "Explications simples pour installer hors ligne sur Mac, Windows ou Linux, obtenir votre premier résultat en deux minutes et garder le plein contrôle sur vos fichiers.",
      tocInstall: "Installation hors ligne",
      tocFirstTask: "Première tâche en 2 min",
      tocSizes: "Petit, Moyen ou Grand",
      tocPrivacy: "Confidentialité et accès",
      tocUndo: "Rétablir une version",
      tocConnections: "Connexions facultatives",

      helpInstallHeading: "1. Installer Cocoon hors ligne sur Mac, Windows et Linux",
      helpInstallMac:
        "Mac (Apple Silicon et Intel) : ouvrez le fichier .dmg téléchargé et glissez Cocoon dans Applications. Aucune connexion Internet n'est requise ensuite.",
      helpInstallWin:
        "Windows (x64 et ARM64) : lancez Cocoon-<format>-win32-<arch>-setup.exe. L'installation se fait pour votre compte sans droits administrateur et conserve vos documents à la désinstallation.",
      helpInstallLinux:
        "Linux (x64 et ARM64) : extrayez Cocoon-<format>-linux-<arch>.tar.gz et lancez ./cocoon. Vous pouvez aussi utiliser packaging/install_or_update.py pour vérifier votre matériel et mettre à jour les modèles indépendamment de l'application.",

      helpFirstTaskHeading: "2. Votre première tâche en 2 minutes",
      helpFirstStep1: "Ouvrez Cocoon et choisissez Français ou English.",
      helpFirstStep2: "Cliquez sur Essayer un exemple (ou Choisir des fichiers pour ouvrir votre propre document).",
      helpFirstStep3: "Consultez l'aperçu non destructif, les citations et les modifications proposées.",
      helpFirstStep4: "Cliquez sur Enregistrer / Appliquer pour enregistrer avec sauvegarde automatique.",

      helpSizesHeading: "3. Choisir entre Petit, Moyen et Grand",
      helpSizesBody:
        "Les trois formats offrent exactement les mêmes fonctionnalités — Courriel, Word, Excel, PowerPoint, PDF/OCR et recherche locale. Choisissez selon la mémoire de votre ordinateur ; Cocoon passe automatiquement à une précision supérieure lorsque la RAM le permet :",
      helpSizeSmall:
        "Petit (8 Go RAM) : démarrage le plus rapide et téléchargement léger pour portables courants (précision augmentée automatiquement sur 12–14 Go de RAM).",
      helpSizeMedium:
        "Moyen (16 Go RAM) : équilibre idéal pour résumés multi-fichiers, chiffriers et rapports détaillés (précision augmentée automatiquement sur 20–28 Go de RAM).",
      helpSizeLarge:
        "Grand (24 Go+ RAM) : analyse locale la plus approfondie avec chargement paresseux depuis SSD afin que le fichier auxiliaire soit lu à la demande sans saturer la RAM (précision accrue sur postes 32–48 Go+).",

      helpPrivacyHeading: "4. Confidentialité et autorisations de fichiers",
      helpPrivacyBody:
        "Cocoon fonctionne hors ligne par défaut sans télémétrie, sans analytique et sans compte. Cocoon ne peut lire que les fichiers que vous sélectionnez ou les dossiers que vous autorisez explicitement, révocables en un clic.",

      helpUndoHeading: "5. Rétablir une version précédente d'un fichier",
      helpUndoBody:
        "Avant de modifier un fichier existant, Cocoon vérifie qu'il n'a pas changé entre-temps et crée une sauvegarde récupérable. Cliquez sur Annuler (Rétablir la version précédente) pour revenir immédiatement à l'état antérieur.",

      helpConnectionsHeading: "6. Connexions courriel et infonuagiques facultatives",
      helpConnectionsBody:
        "Cocoon fonctionne entièrement hors ligne sans aucun compte externe. Les connexions facultatives Google Workspace, Microsoft 365 et Navigateur Web sont désactivées et en lecture seule par défaut. Tout envoi, téléversement, partage, suppression ou soumission exige votre approbation explicite.",

      footerSource: "Code source",
      footerReleases: "Versions",
      footerLicences: "Licences",
      footerCommunity: "Communauté",
      footerPrivacy: "Confidentialité et sécurité",
      footerNote: "Cocoon est un logiciel libre sous licence Apache-2.0. Aucun suivi.",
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

  // Offline file:// fallback synchronized with release-manifest.json
  const FALLBACK_MANIFEST = {
    version: "0.2.0",
    platforms: {
      "macos-arm64": {
        verifyCommand: "shasum -a 256 <filename>",
        runtimeArchiveSha256: "2aabc6be47f7287c30c734c6af2118a765b8e1db17bde84af3a34c134561d84b",
        buildStatusLabelEn: "Runtime & offline staging verified on Apple Silicon; v0.2.0 signed DMG pending release host build",
        buildStatusLabelFr: "Moteur et empaquetage hors ligne vérifiés sur Apple Silicon ; DMG signé v0.2.0 en attente de compilation finale",
      },
      "macos-x64": {
        verifyCommand: "shasum -a 256 <filename>",
        runtimeArchiveSha256: "bae9cd399cb4d676a85c736edbc7c0ef4e186a5be615efd0b8d17bdaaff04b86",
        buildStatusLabelEn: "Pending native Intel macOS x64 host build & qualification",
        buildStatusLabelFr: "En attente de compilation et qualification natives Mac Intel x64",
      },
      "windows-x64": {
        verifyCommand: "Get-FileHash <filename> -Algorithm SHA256",
        runtimeArchiveSha256: "5d91f747a77f5418ba825ec7f6b7a51c31fdbada720a51ad6ba3c3982525fbef",
        buildStatusLabelEn: "Pending native Windows x64 host build",
        buildStatusLabelFr: "En attente de compilation native Windows x64",
      },
      "windows-arm64": {
        verifyCommand: "Get-FileHash <filename> -Algorithm SHA256",
        runtimeArchiveSha256: "ce9979d10ef19cda45ffcec16fe32ccb390ab25b3316ddf2ccf4246cbbd12c98",
        buildStatusLabelEn: "Pending native Windows ARM64 host build & qualification",
        buildStatusLabelFr: "En attente de compilation et qualification natives Windows ARM64",
      },
      "linux-x64": {
        verifyCommand: "sha256sum <filename>",
        runtimeArchiveSha256: "9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b",
        buildStatusLabelEn: "Pending native Linux x64 host build & qualification",
        buildStatusLabelFr: "En attente de compilation et qualification natives Linux x64",
      },
      "linux-arm64": {
        verifyCommand: "sha256sum <filename>",
        runtimeArchiveSha256: "3e4742f96a224d3e28f5eddb9e35dbe69927e63f9abde50fd42231038c4e237d",
        buildStatusLabelEn: "Pending native Linux ARM64 host build & qualification",
        buildStatusLabelFr: "En attente de compilation et qualification natives Linux ARM64",
      },
    },
    tiers: [
      {
        id: "small",
        nameEn: "Small",
        nameFr: "Petit",
        targetRamGb: 8,
        ramBadgeEn: "8 GB RAM",
        ramBadgeFr: "8 Go RAM",
        cpuOnlyCapable: true,
        supportsLazyPleSsd: false,
        summaryEn:
          "Fast everyday drafting, summaries, and office documents on 8 GB computers. Automatically selects higher precision when 12–14 GB RAM is available.",
        summaryFr:
          "Rédaction rapide, résumés et documents bureautiques sur ordinateurs 8 Go. Choisit automatiquement une précision supérieure sur 12–14 Go de RAM.",
        testedHardwareEn:
          "CPU-only verified on Apple Silicon (Nanbeige4.3-3B Apache-2.0, ~4.2 GB runtime RAM); Intel Mac, Windows, and Linux host builds pending native hardware qualification.",
        testedHardwareFr:
          "Vérifié sur CPU Apple Silicon (Nanbeige4.3-3B Apache-2.0, ~4,2 Go RAM) ; Mac Intel, Windows et Linux en attente de qualification matérielle native.",
        modelSha256: "13e6af49c47760a4f05cb438ca6d0828ff351f937e9f3fd78ae87a54b23c67d8",
        pleSha256: null,
        artifacts: makeFallbackArtifacts("small", 3_120_000_000, 3_480_000_000),
      },
      {
        id: "medium",
        nameEn: "Medium",
        nameFr: "Moyen",
        targetRamGb: 16,
        ramBadgeEn: "16 GB RAM",
        ramBadgeFr: "16 Go RAM",
        cpuOnlyCapable: true,
        supportsLazyPleSsd: false,
        summaryEn:
          "Balanced local reasoning for complex reports, multi-file search, and spreadsheets on 16 GB computers. Automatically upgrades precision when 20–28 GB RAM permits.",
        summaryFr:
          "Raisonnement local équilibré pour rapports complexes, recherche multi-fichiers et chiffriers sur 16 Go. Passe automatiquement à une précision supérieure sur 20–28 Go.",
        testedHardwareEn:
          "Designed for 16 GB RAM computers (~11.4 GB runtime RAM, Inkling-2-Mini Apache-2.0); cross-platform host installer qualification in progress.",
        testedHardwareFr:
          "Conçu pour ordinateurs 16 Go de RAM (~11,4 Go en exécution, Inkling-2-Mini Apache-2.0) ; qualification multiplateforme des installateurs en cours.",
        modelSha256: "df264db473adf61660f1968726646a73599e295e882d6a120f675363bd8179e0",
        pleSha256: null,
        artifacts: makeFallbackArtifacts("medium", 10_120_000_000, 10_480_000_000),
      },
      {
        id: "large",
        nameEn: "Large",
        nameFr: "Grand",
        targetRamGb: 24,
        ramBadgeEn: "24 GB+ RAM",
        ramBadgeFr: "24 Go+ RAM",
        cpuOnlyCapable: true,
        supportsLazyPleSsd: true,
        summaryEn:
          "Highest local reasoning quality on 24 GB+ RAM machines using lazy SSD loading (~17.5 GB active RAM). Automatically upgrades precision on 32–48 GB+ systems.",
        summaryFr:
          "Meilleure qualité d'analyse locale sur machines 24 Go+ grâce au chargement paresseux depuis SSD (~17,5 Go RAM actifs). Précision accrue automatiquement sur 32–48 Go+.",
        testedHardwareEn:
          "SSD strongly recommended for lazy SSD lookup shard loading (Qwen4-35B-A3B Apache-2.0); cross-platform host installer qualification in progress.",
        testedHardwareFr:
          "SSD fortement recommandé pour le chargement paresseux du fichier auxiliaire (Qwen4-35B-A3B Apache-2.0) ; qualification multiplateforme en cours.",
        modelSha256: "6c9edd5ee7913f23bb57160408b0f9c7acf9d92354b84dcaba7bdbc0a0e5b033",
        pleSha256: "537fac733dd303202d4d13e517fd27eb0726b4e6452a45ae6540fa5db067ba0e",
        artifacts: makeFallbackArtifacts("large", 15_870_000_000, 37_980_000_000),
      },
    ],
  };

  function detectPlatform() {
    const ua = (navigator.userAgent || "").toLowerCase();
    const plat = (navigator.platform || "").toLowerCase();
    const isArm = ua.includes("arm") || ua.includes("aarch64") || plat.includes("arm");
    if (ua.includes("win") || plat.includes("win")) {
      return isArm ? "windows-arm64" : "windows-x64";
    }
    if (ua.includes("linux") && !ua.includes("android")) {
      return isArm ? "linux-arm64" : "linux-x64";
    }
    return "macos-arm64";
  }

  function formatGigabytes(bytes, locale) {
    const gb = (bytes / 1e9).toFixed(2);
    return locale === "fr" ? `${gb.replace(".", ",")} Go` : `${gb} GB`;
  }

  function getSavedLocale() {
    try {
      const saved = window.localStorage.getItem("cocoon-site-locale");
      if (saved === "fr" || saved === "en") return saved;
    } catch (_) {
      // Ignore storage errors
    }
    const navLang = (navigator.language || "en").toLowerCase();
    return navLang.startsWith("fr") ? "fr" : "en";
  }

  let currentLocale = getSavedLocale();
  let currentPlatform = detectPlatform();
  let activeManifest = FALLBACK_MANIFEST;

  function applyTranslations() {
    const dict = TRANSLATIONS[currentLocale] || TRANSLATIONS.en;
    document.documentElement.lang = currentLocale;

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key && Object.prototype.hasOwnProperty.call(dict, key)) {
        el.textContent = dict[key];
      }
    });

    document.querySelectorAll(".lang-btn").forEach((btn) => {
      const lang = btn.getAttribute("data-lang");
      const active = lang === currentLocale;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    updateHomeCta();
    renderDownloadCards();
  }

  function updateHomeCta() {
    const cta = document.getElementById("hero-download-cta");
    if (!cta) return;
    const dict = TRANSLATIONS[currentLocale] || TRANSLATIONS.en;
    if (currentPlatform.startsWith("windows-")) {
      cta.textContent = dict.heroCtaWin;
    } else if (currentPlatform.startsWith("linux-")) {
      cta.textContent = dict.heroCtaLinux;
    } else {
      cta.textContent = dict.heroCtaMac;
    }
    cta.setAttribute("href", `download.html#${currentPlatform}`);
  }

  function renderDownloadCards() {
    const container = document.getElementById("tier-cards-container");
    if (!container || !activeManifest) return;
    const dict = TRANSLATIONS[currentLocale] || TRANSLATIONS.en;
    const platMeta = (activeManifest.platforms || {})[currentPlatform] || {};

    document.querySelectorAll(".tab-btn").forEach((tab) => {
      const plat = tab.getAttribute("data-platform");
      tab.setAttribute("aria-selected", String(plat === currentPlatform));
    });

    const verifyCmdEl = document.getElementById("verify-command-code");
    if (verifyCmdEl && platMeta.verifyCommand) {
      verifyCmdEl.textContent = platMeta.verifyCommand;
    }

    const statusNoteEl = document.getElementById("platform-status-note");
    if (statusNoteEl && platMeta.buildStatusLabelEn) {
      const statusMsg = currentLocale === "fr" ? platMeta.buildStatusLabelFr : platMeta.buildStatusLabelEn;
      const prefix = currentLocale === "fr" ? "État de la plateforme : " : "Platform status: ";
      statusNoteEl.textContent = `${prefix}${statusMsg}`;
    }

    container.querySelectorAll("[data-tier-card]").forEach((card) => {
      const tierId = card.getAttribute("data-tier-card");
      const tier = activeManifest.tiers.find((t) => t.id === tierId);
      if (!tier) return;
      const artifact = (tier.artifacts || {})[currentPlatform];
      if (!artifact) return;

      const titleEl = card.querySelector("[data-tier-name]");
      const ramEl = card.querySelector("[data-tier-ram]");
      const summaryEl = card.querySelector("[data-tier-summary]");
      const dlSizeEl = card.querySelector("[data-tier-download-size]");
      const instSizeEl = card.querySelector("[data-tier-installed-size]");
      const ramSpecEl = card.querySelector("[data-tier-ram-spec]");
      const cpuEl = card.querySelector("[data-tier-cpu]");
      const hwEl = card.querySelector("[data-tier-hardware]");
      const shaEl = card.querySelector("[data-tier-sha256]");
      const linkEl = card.querySelector("[data-tier-download-link]");

      if (titleEl) titleEl.textContent = currentLocale === "fr" ? tier.nameFr : tier.nameEn;
      if (ramEl) {
        ramEl.textContent =
          currentLocale === "fr"
            ? tier.ramBadgeFr || `${tier.targetRamGb} Go RAM`
            : tier.ramBadgeEn || `${tier.targetRamGb} GB RAM`;
      }
      if (summaryEl) {
        summaryEl.textContent = currentLocale === "fr" ? tier.summaryFr : tier.summaryEn;
      }
      if (dlSizeEl) dlSizeEl.textContent = formatGigabytes(artifact.downloadBytes, currentLocale);
      if (instSizeEl) instSizeEl.textContent = formatGigabytes(artifact.installedBytes, currentLocale);
      if (ramSpecEl) {
        const suffix = tier.id === "large" ? "+" : "";
        ramSpecEl.textContent =
          currentLocale === "fr" ? `${tier.targetRamGb} Go${suffix}` : `${tier.targetRamGb} GB${suffix}`;
      }
      if (cpuEl) cpuEl.textContent = tier.cpuOnlyCapable ? dict.specYes : "—";
      if (hwEl) {
        hwEl.textContent =
          currentLocale === "fr" ? tier.testedHardwareFr : tier.testedHardwareEn;
      }
      if (shaEl) {
        const fallbackPending =
          currentLocale === "fr"
            ? platMeta.buildStatusLabelFr || "En attente de compilation native"
            : platMeta.buildStatusLabelEn || "Pending native host build";
        const installerLine = artifact.sha256
          ? `Installer SHA-256: ${artifact.sha256}${artifact.signingStatus === "unsigned_adhoc" ? " (unsigned local build)" : ""}`
          : fallbackPending;
        const lines = [artifact.filename, installerLine];
        if (tier.modelSha256) {
          lines.push(`Model SHA-256 (Apache-2.0): ${tier.modelSha256}`);
        }
        if (tier.pleSha256) {
          lines.push(`Lazy SSD PLE Shard SHA-256: ${tier.pleSha256}`);
        }
        if (platMeta.runtimeArchiveSha256) {
          lines.push(`llama.cpp b13171 Archive SHA-256: ${platMeta.runtimeArchiveSha256}`);
        }
        shaEl.textContent = lines.join("\n");
      }
      if (linkEl) {
        linkEl.setAttribute("href", artifact.downloadUrl);
        linkEl.setAttribute("download", artifact.filename);
        linkEl.textContent = `${dict.downloadArtifactBtn} (${artifact.filename})`;
      }
    });
  }

  function loadManifest() {
    if (typeof window.fetch !== "function") return;
    fetch("./release-manifest.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.tiers)) {
          activeManifest = data;
          renderDownloadCards();
        }
      })
      .catch(() => {
        // Offline file:// fallback already loaded
      });
  }

  function init() {
    const hashPlat = (window.location.hash || "").replace(/^#/, "");
    if (ALL_PLATFORMS.includes(hashPlat)) {
      currentPlatform = hashPlat;
    }

    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lang = btn.getAttribute("data-lang");
        if (lang === "en" || lang === "fr") {
          currentLocale = lang;
          try {
            window.localStorage.setItem("cocoon-site-locale", lang);
          } catch (_) {
            // Ignore storage errors
          }
          applyTranslations();
        }
      });
    });

    const overrideBtn = document.getElementById("hero-os-override");
    if (overrideBtn) {
      const cycle = ["macos-arm64", "windows-x64", "linux-x64"];
      overrideBtn.addEventListener("click", () => {
        const idx = cycle.indexOf(currentPlatform);
        currentPlatform = cycle[(idx + 1) % cycle.length];
        updateHomeCta();
      });
    }

    document.querySelectorAll(".tab-btn").forEach((tab) => {
      tab.addEventListener("click", () => {
        const plat = tab.getAttribute("data-platform");
        if (plat && ALL_PLATFORMS.includes(plat)) {
          currentPlatform = plat;
          renderDownloadCards();
        }
      });
    });

    applyTranslations();
    loadManifest();
  }

  if (typeof window !== "undefined" && typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})();
