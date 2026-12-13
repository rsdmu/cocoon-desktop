/* Cocoon Public Website — Zero-dependency offline-safe EN/FR localization & release manifest loader */
(function () {
  "use strict";

  const TRANSLATIONS = {
    en: {
      skipToMain: "Skip to main content",
      navDownload: "Download",
      navWhatItDoes: "What it does",
      navHelp: "Help",

      heroEyebrow: "Free & Open Source · Apache-2.0",
      heroHeading: "Private, offline AI for everyday work on Mac and Windows.",
      heroLead:
        "Free, open-source local AI for everyday work on Mac and Windows — private, offline, no account or subscription.",
      heroCtaDefault: "Download Cocoon",
      heroCtaMac: "Download Cocoon for Mac",
      heroCtaWin: "Download Cocoon for Windows",
      heroChooseSize: "Compare Small, Medium & Large",
      heroSwitchToWin: "Need Windows instead?",
      heroSwitchToMac: "Need Mac instead?",
      trustOffline: "Works 100% offline",
      trustNoAccount: "No account or subscription",
      trustOpenSource: "Open source (Apache-2.0)",
      trustReversible: "Preview & Undo before saving",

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
      step1Desc: "Pick Small, Medium, or Large for your Mac or Windows computer — no registration or checkout.",
      step2Title: "Install",
      step2Desc: "Run the complete offline installer. Everything you need is bundled inside.",
      step3Title: "Pick a file or example",
      step3Desc: "Choose English or Français, open a document, or click a built-in example to try right away.",
      step4Title: "Save your finished work",
      step4Desc: "Review the preview and citations, save with automatic backup, or undo in one click.",

      downloadTitle: "Download Cocoon",
      downloadLead:
        "Choose your computer and package size below. Every download is a complete offline installer with no sign-up and no hidden charges.",
      allFeaturesBanner: "All three sizes include every feature. No paywalls.",
      platformMacTab: "Mac (Apple Silicon, macOS 14+)",
      platformWinTab: "Windows (64-bit x64, Windows 11)",
      hardwareNote:
        "Platform note: Intel Mac and Windows ARM builds are not offered yet and will be added only after full hardware qualification.",
      specDownloadSize: "Complete offline download",
      specInstalledSize: "Installed disk space",
      specTargetRam: "Recommended RAM",
      specCpuCapable: "CPU-only capable",
      specYes: "Yes",
      checksumSummary: "Verify SHA-256 checksum",
      downloadArtifactBtn: "Direct download",
      verifyHeading: "How to verify your download",
      verifyBody:
        "After downloading, you can verify the SHA-256 checksum locally to confirm file integrity before installing.",
      needHelpLink: "Read the 2-minute Quick Start guide →",

      helpTitle: "Cocoon Help & Quick Start",
      helpLead:
        "Plain-language guidance for installing offline, getting your first result in two minutes, and staying in control of your files.",
      tocInstall: "Installing offline",
      tocFirstTask: "First task in 2 minutes",
      tocSizes: "Small vs Medium vs Large",
      tocPrivacy: "Privacy & file permissions",
      tocUndo: "Recovering previous versions",
      tocConnections: "Optional connections",

      helpInstallHeading: "1. Installing offline on Mac & Windows",
      helpInstallMac:
        "Mac (Apple Silicon, macOS 14+): Open the downloaded .dmg file and drag Cocoon into Applications. No internet connection is required after download.",
      helpInstallWin:
        "Windows 11 (64-bit x64): Run Cocoon-<size>-win32-x64-setup.exe. It installs per-user without requiring administrator privileges and leaves your documents untouched on uninstall.",

      helpFirstTaskHeading: "2. Your first task in 2 minutes",
      helpFirstStep1: "Open Cocoon and select English or Français.",
      helpFirstStep2: "Click Try an example (or Choose files to select your own document).",
      helpFirstStep3: "Review the non-destructive preview, citations, and any proposed changes.",
      helpFirstStep4: "Click Save / Apply to write your finished file with an automatic backup.",

      helpSizesHeading: "3. Choosing Small vs Medium vs Large",
      helpSizesBody:
        "All three sizes include every Cocoon feature — Email, Word, Excel, PowerPoint, PDF/OCR, and local search. Pick based on your computer's memory:",
      helpSizeSmall: "Small (8 GB RAM target): Fastest startup and smallest download for everyday laptops.",
      helpSizeMedium: "Medium (16 GB RAM target): Best balance for multi-file summaries, spreadsheets, and longer reports.",
      helpSizeLarge: "Large (32 GB RAM target): Highest local reasoning depth for lengthy documents on 32 GB workstations.",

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
      heroHeading: "L'IA locale et privée pour le travail quotidien sur Mac et Windows.",
      heroLead:
        "IA locale gratuite et libre pour le travail quotidien sur Mac et Windows — privée, hors ligne, sans compte ni abonnement.",
      heroCtaDefault: "Télécharger Cocoon",
      heroCtaMac: "Télécharger Cocoon pour Mac",
      heroCtaWin: "Télécharger Cocoon pour Windows",
      heroChooseSize: "Comparer Petit, Moyen et Grand",
      heroSwitchToWin: "Vous utilisez plutôt Windows ?",
      heroSwitchToMac: "Vous utilisez plutôt un Mac ?",
      trustOffline: "Fonctionne 100 % hors ligne",
      trustNoAccount: "Sans compte ni abonnement",
      trustOpenSource: "Logiciel libre (Apache-2.0)",
      trustReversible: "Aperçu et annulation avant enregistrement",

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
      step1Desc: "Choisissez Petit, Moyen ou Grand pour votre Mac ou PC Windows — sans inscription ni paiement.",
      step2Title: "Installer",
      step2Desc: "Lancez l'installateur hors ligne complet. Tout le nécessaire est déjà inclus.",
      step3Title: "Choisir un fichier ou un exemple",
      step3Desc: "Sélectionnez Français ou English, ouvrez un document ou cliquez sur un exemple intégré.",
      step4Title: "Enregistrer votre travail",
      step4Desc: "Vérifiez l'aperçu et les citations, enregistrez avec copie de sauvegarde ou annulez en un clic.",

      downloadTitle: "Télécharger Cocoon",
      downloadLead:
        "Choisissez votre système et le format adapté à votre ordinateur. Chaque téléchargement est un installateur hors ligne complet, sans inscription ni frais cachés.",
      allFeaturesBanner: "Les trois formats incluent toutes les fonctionnalités. Aucun mur payant.",
      platformMacTab: "Mac (Apple Silicon, macOS 14+)",
      platformWinTab: "Windows (64 bits x64, Windows 11)",
      hardwareNote:
        "Compatibilité matérielle : les versions Mac Intel et Windows ARM ne sont pas encore proposées et seront ajoutées uniquement après qualification matérielle.",
      specDownloadSize: "Téléchargement hors ligne complet",
      specInstalledSize: "Espace disque installé",
      specTargetRam: "Mémoire vive recommandée",
      specCpuCapable: "Fonctionne sur CPU seul",
      specYes: "Oui",
      checksumSummary: "Vérifier l'empreinte SHA-256",
      downloadArtifactBtn: "Téléchargement direct",
      verifyHeading: "Vérifier l'intégrité du fichier",
      verifyBody:
        "Après le téléchargement, vous pouvez vérifier l'empreinte SHA-256 localement avant d'installer Cocoon.",
      needHelpLink: "Lire le guide de démarrage en 2 minutes →",

      helpTitle: "Aide et démarrage rapide Cocoon",
      helpLead:
        "Explications simples pour installer hors ligne, obtenir votre premier résultat en deux minutes et garder le plein contrôle sur vos fichiers.",
      tocInstall: "Installation hors ligne",
      tocFirstTask: "Première tâche en 2 min",
      tocSizes: "Petit, Moyen ou Grand",
      tocPrivacy: "Confidentialité et accès",
      tocUndo: "Rétablir une version",
      tocConnections: "Connexions facultatives",

      helpInstallHeading: "1. Installer Cocoon hors ligne sur Mac et Windows",
      helpInstallMac:
        "Mac (Apple Silicon, macOS 14+) : ouvrez le fichier .dmg téléchargé et glissez Cocoon dans Applications. Aucune connexion Internet n'est nécessaire ensuite.",
      helpInstallWin:
        "Windows 11 (64 bits x64) : lancez Cocoon-<format>-win32-x64-setup.exe. L'installation se fait pour votre compte sans droits administrateur et conserve vos documents lors d'une désinstallation.",

      helpFirstTaskHeading: "2. Votre première tâche en 2 minutes",
      helpFirstStep1: "Ouvrez Cocoon et choisissez Français ou English.",
      helpFirstStep2: "Cliquez sur Essayer un exemple (ou Choisir des fichiers pour ouvrir votre propre document).",
      helpFirstStep3: "Consultez l'aperçu non destructif, les citations et les modifications proposées.",
      helpFirstStep4: "Cliquez sur Enregistrer / Appliquer pour enregistrer avec sauvegarde automatique.",

      helpSizesHeading: "3. Choisir entre Petit, Moyen et Grand",
      helpSizesBody:
        "Les trois formats offrent exactement les mêmes fonctionnalités — Courriel, Word, Excel, PowerPoint, PDF/OCR et recherche locale. Choisissez selon la mémoire de votre ordinateur :",
      helpSizeSmall: "Petit (cible 8 Go de RAM) : démarrage le plus rapide et téléchargement le plus léger pour portables courants.",
      helpSizeMedium: "Moyen (cible 16 Go de RAM) : meilleur équilibre pour résumés multi-fichiers, chiffriers et rapports détaillés.",
      helpSizeLarge: "Grand (cible 32 Go de RAM) : analyse locale la plus approfondie pour longs documents sur postes 32 Go.",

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

  // Offline file:// fallback synchronized with release-manifest.json
  const FALLBACK_MANIFEST = {
    version: "0.1.0",
    platforms: {
      "macos-arm64": {
        verifyCommand: "shasum -a 256 <filename>",
      },
      "windows-x64": {
        verifyCommand: "Get-FileHash <filename> -Algorithm SHA256",
      },
    },
    tiers: [
      {
        id: "small",
        nameEn: "Small",
        nameFr: "Petit",
        targetRamGb: 8,
        cpuOnlyCapable: true,
        summaryEn: "Fast everyday drafting, summaries, and office documents on 8 GB laptops.",
        summaryFr: "Rédaction rapide, résumés et documents bureautiques sur ordinateurs 8 Go.",
        testedHardwareEn: "Measured on Apple Silicon M2 Max (CPU-only peak ~2.8 GiB RSS; 8 GB laptops & Windows 11 x64 pending physical hardware test).",
        testedHardwareFr: "Mesuré sur Apple Silicon M2 Max (CPU seul pic ~2,8 Gio RSS ; portables 8 Go et Windows 11 x64 en attente de test matériel).",
        artifacts: {
          "macos-arm64": {
            filename: "Cocoon-small-macos-arm64.dmg",
            downloadUrl: "./releases/0.1.0/Cocoon-small-macos-arm64.dmg",
            downloadBytes: 1592349641,
            installedBytes: 1956716544,
            sha256: "2793213acf8e0707f04d192e660360258a445aa89146e190cba25f2514d9862b",
            signingStatus: "unsigned_adhoc",
          },
          "windows-x64": {
            filename: "Cocoon-small-win32-x64-setup.exe",
            downloadUrl: "./releases/0.1.0/Cocoon-small-win32-x64-setup.exe",
            downloadBytes: 1466258950,
            installedBytes: 1740000000,
            sha256: null,
            buildStatus: "pending_windows_host_build",
          },
        },
      },
      {
        id: "medium",
        nameEn: "Medium",
        nameFr: "Moyen",
        targetRamGb: 16,
        cpuOnlyCapable: true,
        summaryEn: "Balanced reasoning for complex reports, multi-file search, and spreadsheets on 16 GB computers.",
        summaryFr: "Raisonnement équilibré pour rapports complexes, recherche multi-fichiers et chiffriers sur 16 Go.",
        testedHardwareEn: "Measured on Apple Silicon M2 Max (CPU-only peak ~5.6 GiB RSS, 1.00 rubric; 16 GB laptops & Windows 11 x64 pending physical hardware test).",
        testedHardwareFr: "Mesuré sur Apple Silicon M2 Max (CPU seul pic ~5,6 Gio RSS, score 1,00 ; portables 16 Go et Windows 11 x64 en attente de test matériel).",
        artifacts: {
          "macos-arm64": {
            filename: "Cocoon-medium-macos-arm64.dmg",
            downloadUrl: "./releases/0.1.0/Cocoon-medium-macos-arm64.dmg",
            downloadBytes: 3035857627,
            installedBytes: 3416817664,
            sha256: "904885d2da532afd14a8de71717aeb6f3f42fd5e0f54e1de1db712537b388f26",
            signingStatus: "unsigned_adhoc",
          },
          "windows-x64": {
            filename: "Cocoon-medium-win32-x64-setup.exe",
            downloadUrl: "./releases/0.1.0/Cocoon-medium-win32-x64-setup.exe",
            downloadBytes: 2926361000,
            installedBytes: 3200000000,
            sha256: null,
            buildStatus: "pending_windows_host_build",
          },
        },
      },
      {
        id: "large",
        nameEn: "Large",
        nameFr: "Grand",
        targetRamGb: 32,
        cpuOnlyCapable: true,
        summaryEn: "Highest local reasoning quality for long documents and detailed analysis on 32 GB machines.",
        summaryFr: "Meilleure qualité d'analyse locale pour longs documents sur ordinateurs 32 Go.",
        testedHardwareEn: "Measured on Apple Silicon M2 Max 32 GB (CPU-only peak ~10.3 GiB RSS, 1.00 rubric; Windows 11 x64 pending physical hardware test).",
        testedHardwareFr: "Mesuré sur Apple Silicon M2 Max 32 Go (CPU seul pic ~10,3 Gio RSS, score 1,00 ; Windows 11 x64 en attente de test matériel).",
        artifacts: {
          "macos-arm64": {
            filename: "Cocoon-large-macos-arm64.dmg",
            downloadUrl: "./releases/0.1.0/Cocoon-large-macos-arm64.dmg",
            downloadBytes: 5943202850,
            installedBytes: 6356402176,
            sha256: "861d2124931980c0c316dc34e5c459b82d57e30566a1f1d17f126fb3df8398dd",
            signingStatus: "unsigned_adhoc",
          },
          "windows-x64": {
            filename: "Cocoon-large-win32-x64-setup.exe",
            downloadUrl: "./releases/0.1.0/Cocoon-large-win32-x64-setup.exe",
            downloadBytes: 5865945000,
            installedBytes: 6140000000,
            sha256: null,
            buildStatus: "pending_windows_host_build",
          },
        },
      },
    ],
  };

  function detectPlatform() {
    const ua = (navigator.userAgent || "").toLowerCase();
    const plat = (navigator.platform || "").toLowerCase();
    if (ua.includes("win") || plat.includes("win")) {
      return "windows-x64";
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
      // Ignore storage access errors in restricted modes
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
    const overrideBtn = document.getElementById("hero-os-override");
    if (!cta) return;
    const dict = TRANSLATIONS[currentLocale] || TRANSLATIONS.en;
    if (currentPlatform === "windows-x64") {
      cta.textContent = dict.heroCtaWin;
      cta.setAttribute("href", "download.html#windows-x64");
      if (overrideBtn) overrideBtn.textContent = dict.heroSwitchToMac;
    } else {
      cta.textContent = dict.heroCtaMac;
      cta.setAttribute("href", "download.html#macos-arm64");
      if (overrideBtn) overrideBtn.textContent = dict.heroSwitchToWin;
    }
  }

  function renderDownloadCards() {
    const container = document.getElementById("tier-cards-container");
    if (!container || !activeManifest) return;
    const dict = TRANSLATIONS[currentLocale] || TRANSLATIONS.en;

    document.querySelectorAll(".tab-btn").forEach((tab) => {
      const plat = tab.getAttribute("data-platform");
      tab.setAttribute("aria-selected", String(plat === currentPlatform));
    });

    const verifyCmdEl = document.getElementById("verify-command-code");
    if (verifyCmdEl && activeManifest.platforms && activeManifest.platforms[currentPlatform]) {
      verifyCmdEl.textContent = activeManifest.platforms[currentPlatform].verifyCommand;
    }

    container.querySelectorAll("[data-tier-card]").forEach((card) => {
      const tierId = card.getAttribute("data-tier-card");
      const tier = activeManifest.tiers.find((t) => t.id === tierId);
      if (!tier) return;
      const artifact = tier.artifacts[currentPlatform];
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
            ? `${tier.targetRamGb} Go RAM`
            : `${tier.targetRamGb} GB RAM`;
      }
      if (summaryEl) {
        summaryEl.textContent = currentLocale === "fr" ? tier.summaryFr : tier.summaryEn;
      }
      if (dlSizeEl) dlSizeEl.textContent = formatGigabytes(artifact.downloadBytes, currentLocale);
      if (instSizeEl) instSizeEl.textContent = formatGigabytes(artifact.installedBytes, currentLocale);
      if (ramSpecEl) {
        ramSpecEl.textContent =
          currentLocale === "fr" ? `${tier.targetRamGb} Go` : `${tier.targetRamGb} GB`;
      }
      if (cpuEl) cpuEl.textContent = tier.cpuOnlyCapable ? dict.specYes : "—";
      if (hwEl) {
        hwEl.textContent =
          currentLocale === "fr" ? tier.testedHardwareFr : tier.testedHardwareEn;
      }
      if (shaEl) {
        const checksumLine = artifact.sha256
          ? `${artifact.sha256}${artifact.signingStatus === "unsigned_adhoc" ? " (unsigned local build)" : ""}`
          : currentLocale === "fr"
            ? "En attente de compilation native Windows x64"
            : "Pending native Windows x64 host build";
        shaEl.textContent = `${artifact.filename}\n${checksumLine}`;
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
    if (window.location.hash === "#windows-x64") {
      currentPlatform = "windows-x64";
    } else if (window.location.hash === "#macos-arm64") {
      currentPlatform = "macos-arm64";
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
      overrideBtn.addEventListener("click", () => {
        currentPlatform =
          currentPlatform === "macos-arm64" ? "windows-x64" : "macos-arm64";
        updateHomeCta();
      });
    }

    document.querySelectorAll(".tab-btn").forEach((tab) => {
      tab.addEventListener("click", () => {
        const plat = tab.getAttribute("data-platform");
        if (plat === "macos-arm64" || plat === "windows-x64") {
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
