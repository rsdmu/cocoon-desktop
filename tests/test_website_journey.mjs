import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const WEBSITE_DIR = path.join(REPO_ROOT, "packages", "website");

const HTML_PAGES = ["index.html", "download.html", "help.html"];
const ALL_PLATFORMS = [
  "macos-arm64",
  "macos-x64",
  "windows-x64",
  "windows-arm64",
  "linux-x64",
  "linux-arm64",
];

function readWebsiteFile(filename) {
  const fullPath = path.join(WEBSITE_DIR, filename);
  assert.ok(fs.existsSync(fullPath), `Expected website file to exist: ${filename}`);
  return fs.readFileSync(fullPath, "utf-8");
}

function extractTranslationDicts(appJsSource) {
  const match = appJsSource.match(/const TRANSLATIONS = (\{[\s\S]*?\n  \});/);
  assert.ok(match, "Could not locate TRANSLATIONS dictionary in app.js");
  return new Function(`return (${match[1]});`)();
}

describe("Cocoon Public Website — Structure, 6-Platform Honesty, Friction-Free Journey & Accessibility", () => {
  it("contains all required static files and well-formed HTML5 landmarks", () => {
    for (const file of [...HTML_PAGES, "styles.css", "pages.css", "app.js", "release-manifest.json"]) {
      const content = readWebsiteFile(file);
      assert.ok(content.trim().length > 0, `${file} must not be empty`);
    }

    for (const page of HTML_PAGES) {
      const html = readWebsiteFile(page);
      assert.match(html, /^<!DOCTYPE html>/i, `${page} must start with <!DOCTYPE html>`);
      assert.match(html, /<html\s+lang="en"/i, `${page} must declare lang attribute`);
      assert.match(html, /<meta\s+charset="utf-8"\s*\/?>/i, `${page} must declare UTF-8 charset`);
      assert.match(html, /<title>[^<]+<\/title>/i, `${page} must include a non-empty <title>`);

      for (const landmark of ["header", "nav", "main", "footer"]) {
        const openCount = (html.match(new RegExp(`<${landmark}\\b`, "gi")) || []).length;
        const closeCount = (html.match(new RegExp(`</${landmark}>`, "gi")) || []).length;
        assert.ok(openCount >= 1, `${page} must contain <${landmark}> landmark`);
        assert.equal(openCount, closeCount, `${page} must have balanced <${landmark}> tags`);
      }

      assert.match(html, /class="skip-link"/, `${page} must provide a keyboard skip link`);
      assert.doesNotMatch(
        html,
        /<(?:script|link)[^>]+(?:src|href)="https?:\/\//i,
        `${page} must not depend on remote CDN scripts or stylesheets (offline-safe)`,
      );
    }
  });

  it("exposes primary nav (Download / What it does / Help), EN/FR toggle, and secondary footer links on every page", () => {
    for (const page of HTML_PAGES) {
      const html = readWebsiteFile(page);
      assert.match(html, /aria-label="Primary navigation"/, `${page} needs labeled primary nav`);
      assert.match(html, /data-i18n="navDownload"[\s\S]*?>\s*Download\s*</, `${page} missing Download nav`);
      assert.match(html, /data-i18n="navWhatItDoes"[\s\S]*?>\s*What it does\s*</, `${page} missing What it does nav`);
      assert.match(html, /data-i18n="navHelp"[\s\S]*?>\s*Help\s*</, `${page} missing Help nav`);

      assert.match(html, /data-lang="en"/, `${page} missing EN toggle button`);
      assert.match(html, /data-lang="fr"/, `${page} missing FR toggle button`);
      assert.match(html, /aria-label="Language"/, `${page} language group needs aria-label`);

      assert.match(html, /data-i18n="footerSource"[\s\S]*?Source code/, `${page} missing Source code footer link`);
      assert.match(html, /data-i18n="footerReleases"[\s\S]*?Releases/, `${page} missing Releases footer link`);
      assert.match(html, /data-i18n="footerLicences"[\s\S]*?Licences/, `${page} missing Licences footer link`);
      assert.match(html, /data-i18n="footerCommunity"[\s\S]*?Community/, `${page} missing Community footer link`);
      assert.match(html, /data-i18n="footerPrivacy"[\s\S]*?Privacy &amp; Security/, `${page} missing Privacy & Security footer link`);
    }
  });

  it("enforces zero registration, zero checkout, zero email capture, and zero API key forms", () => {
    const forbiddenInputPatterns = [
      /<form\b/i,
      /<input\b/i,
      /credit\s*card/i,
      /enter\s+your\s+email/i,
      /create\s+an?\s+account/i,
      /sign\s+in\s+to\s+download/i,
      /api[\s_-]*key/i,
      /start\s+free\s+trial/i,
    ];

    for (const page of HTML_PAGES) {
      const html = readWebsiteFile(page);
      for (const pattern of forbiddenInputPatterns) {
        assert.doesNotMatch(
          html,
          pattern,
          `${page} must not include friction/paywall/account pattern: ${pattern}`,
        );
      }
    }
  });

  it("delivers homepage purpose statement for Mac, Windows & Linux, direct CTA, 5 everyday tasks, and 4-step journey", () => {
    const html = readWebsiteFile("index.html");
    assert.match(
      html,
      /Free,\s+open-source\s+local\s+AI\s+for\s+everyday\s+work\s+on\s+Mac,\s+Windows,\s+and[\s\S]*?Linux/i,
    );
    assert.match(html, /id="hero-download-cta"/);
    assert.match(html, /id="hero-os-override"/);

    assert.match(html, /data-i18n="taskEmailTitle"/);
    assert.match(html, /data-i18n="taskWordTitle"/);
    assert.match(html, /data-i18n="taskExcelTitle"/);
    assert.match(html, /data-i18n="taskPptTitle"/);
    assert.match(html, /data-i18n="taskDocsTitle"/);

    assert.match(html, /data-i18n="step1Title"[^>]*>Download</);
    assert.match(html, /data-i18n="step2Title"[^>]*>Install</);
    assert.match(html, /data-i18n="step3Title"[^>]*>Pick a file or example</);
    assert.match(html, /data-i18n="step4Title"[^>]*>Save your finished work</);
  });

  it("exposes all 6 platforms and Small (8 GB) / Medium (16 GB) / Large (24 GB+ RAM) with honest checksums", () => {
    const html = readWebsiteFile("download.html");
    const manifest = JSON.parse(readWebsiteFile("release-manifest.json"));

    assert.equal(manifest.allFeaturesIncludedInAllTiers, true);
    assert.match(html, /All three sizes include every feature\. No paywalls\./);
    assert.match(html, /higher\s+precision\s+when\s+extra\s+RAM\s+permits/i);
    assert.match(html, /lazy\s+SSD\s+loading/i);

    for (const platform of ALL_PLATFORMS) {
      assert.match(
        html,
        new RegExp(`data-platform="${platform}"`),
        `download.html missing platform tab for ${platform}`,
      );
      const platMeta = manifest.platforms[platform];
      assert.ok(platMeta, `release-manifest.json missing platform metadata for ${platform}`);
      assert.match(
        platMeta.runtimeArchiveSha256,
        /^[a-f0-9]{64}$/,
        `Platform ${platform} must carry verified 64-char llama.cpp b13171 archive SHA-256`,
      );
      assert.ok(platMeta.verifyCommand && platMeta.verifyCommand.length > 5);
    }

    assert.equal(manifest.tiers.length, 3);
    const expectedRam = { small: 8, medium: 16, large: 24 };

    for (const tier of manifest.tiers) {
      assert.equal(tier.targetRamGb, expectedRam[tier.id]);
      assert.equal(tier.cpuOnlyCapable, true);
      assert.match(
        tier.modelSha256,
        /^[a-f0-9]{64}$/,
        `Tier ${tier.id} must carry verified 64-char modelSha256`,
      );
      if (tier.id === "large") {
        assert.equal(tier.supportsLazyPleSsd, true);
        assert.match(tier.pleSha256, /^[a-f0-9]{64}$/, "Large tier must carry verified 64-char pleSha256");
      }
      assert.match(
        html,
        new RegExp(`data-tier-card="${tier.id}"`),
        `download.html missing card for tier ${tier.id}`,
      );

      for (const platform of ALL_PLATFORMS) {
        const artifact = tier.artifacts[platform];
        assert.ok(artifact, `Missing ${platform} artifact for tier ${tier.id}`);
        assert.ok(artifact.downloadBytes > 1e8, "downloadBytes must be realistic");
        assert.ok(
          artifact.installedBytes >= artifact.downloadBytes,
          "installedBytes must be >= downloadBytes",
        );
        if (String(artifact.buildStatus || "").startsWith("pending_")) {
          assert.equal(
            artifact.sha256,
            null,
            `Unbuilt host artifact ${tier.id}/${platform} must NEVER fake a SHA-256 hash`,
          );
        } else {
          assert.match(
            artifact.sha256,
            /^[a-f0-9]{64}$/,
            `Built artifact SHA-256 for ${tier.id}/${platform} must be 64-char hex`,
          );
        }
        assert.ok(artifact.downloadUrl.startsWith("./releases/"));
      }
    }
  });

  it("covers all required plain-language topics in help.html including Mac, Windows, Linux & lazy SSD loading", () => {
    const html = readWebsiteFile("help.html");
    for (const sectionId of ["install", "first-task", "sizes", "privacy", "undo", "connections"]) {
      assert.match(html, new RegExp(`id="${sectionId}"`), `help.html missing section #${sectionId}`);
    }
    assert.match(html, /Mac \(Apple Silicon &amp; Intel\)/i);
    assert.match(html, /Windows \(x64 &amp; ARM64\)/i);
    assert.match(html, /Linux \(x64 &amp; ARM64\)/i);
    assert.match(html, /lazy\s+SSD\s+loading/i);
    assert.match(html, /24 GB\+ RAM/i);
  });

  it("provides complete EN and FR translations for every data-i18n key across all pages", () => {
    const appJs = readWebsiteFile("app.js");
    const translations = extractTranslationDicts(appJs);
    assert.ok(translations.en && translations.fr, "Both en and fr dictionaries must exist");

    const usedKeys = new Set();
    for (const page of HTML_PAGES) {
      const html = readWebsiteFile(page);
      for (const match of html.matchAll(/data-i18n="([^"]+)"/g)) {
        usedKeys.add(match[1]);
      }
    }

    assert.ok(usedKeys.size >= 45, `Expected comprehensive i18n coverage, found ${usedKeys.size} keys`);
    for (const key of usedKeys) {
      assert.equal(typeof translations.en[key], "string", `Missing EN translation for key: ${key}`);
      assert.ok(translations.en[key].trim().length > 0, `Empty EN translation for key: ${key}`);
      assert.equal(typeof translations.fr[key], "string", `Missing FR translation for key: ${key}`);
      assert.ok(translations.fr[key].trim().length > 0, `Empty FR translation for key: ${key}`);
    }
  });
});
