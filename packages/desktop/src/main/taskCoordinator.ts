import fs from "node:fs";
import path from "node:path";
import type {
  ApprovalDecision,
  Citation,
  EditReceipt,
  PendingApprovalRequest,
  PreviewArtifact,
  TaskRequest,
  TaskResult,
} from "@cocoon/shared";
import type { AdapterBridge } from "./adapterBridge.js";
import type { FileFingerprint, LocalBackupManager } from "./localBackup.js";
import type { PermissionStore } from "./permissions.js";
import {
  buildPreviewArtifact,
  formatEmlContent,
  inferShortcut,
  type ExtractedFileContext,
} from "./previewBuilder.js";

interface StoredPreview {
  request: TaskRequest;
  preview: PreviewArtifact;
  sourceFingerprints: Map<string, FileFingerprint | null>;
  createdAt: string;
}

const EXTERNAL_ACTION_PATTERNS: Array<{
  actionType: PendingApprovalRequest["actionType"];
  connectorId: PendingApprovalRequest["connectorId"];
  regex: RegExp;
}> = [
  {
    actionType: "send_email",
    connectorId: "google_workspace",
    regex: /\b(send\s+(this\s+|the\s+|a\s+|an\s+)?(\w+\s+)?(e?-?mail|reply|message|response)|envoyer\s+(ce\s+|le\s+|un\s+|une\s+)?(\w+\s+)?(courriel|r[ée]ponse|message))\b/i,
  },
  {
    actionType: "upload_file",
    connectorId: "google_workspace",
    regex: /\b(upload\s+to|téléverser|televerser)\b/i,
  },
  {
    actionType: "share_file",
    connectorId: "google_workspace",
    regex: /\b(share\s+(this\s+|the\s+)?file|partager\s+(ce\s+|le\s+)?fichier)\b/i,
  },
  {
    actionType: "delete_file",
    connectorId: "local",
    regex: /\b(delete\s+(this\s+|the\s+)?file|supprimer\s+(ce\s+|le\s+)?fichier)\b/i,
  },
  {
    actionType: "browser_submit",
    connectorId: "browser",
    regex: /\b(submit\s+(the\s+)?form|soumettre\s+(le\s+)?formulaire)\b/i,
  },
];

function unwrapResult(json?: Record<string, unknown>): Record<string, unknown> | null {
  if (!json) return null;
  if (json.result && typeof json.result === "object" && !Array.isArray(json.result)) {
    return json.result as Record<string, unknown>;
  }
  return json;
}

export class TaskCoordinator {
  private readonly permissions: PermissionStore;
  private readonly backups: LocalBackupManager;
  private readonly bridge: AdapterBridge;
  private readonly previews = new Map<string, StoredPreview>();
  private readonly approvalToTask = new Map<string, string>();

  constructor(
    permissions: PermissionStore,
    backups: LocalBackupManager,
    bridge: AdapterBridge,
  ) {
    this.permissions = permissions;
    this.backups = backups;
    this.bridge = bridge;
  }

  async runTask(request: TaskRequest): Promise<TaskResult> {
    const startedAt = Date.now();
    this.bridge.clearCancellation(request.id);
    this.permissions.markOnboardingComplete();

    try {
      const prompt = request.prompt.trim();
      if (!prompt) {
        return {
          requestId: request.id,
          status: "error",
          errorMessage:
            request.locale === "fr"
              ? "Veuillez décrire ce que vous souhaitez accomplir."
              : "Please describe what you need done.",
          durationMs: Date.now() - startedAt,
        };
      }

      const allowedFiles = request.selectedFiles.map((filePath) =>
        this.permissions.assertPathAllowed(filePath, "read"),
      );

      const shortcut = inferShortcut(request);
      const contexts: ExtractedFileContext[] = [];
      const sourceFingerprints = new Map<string, FileFingerprint | null>();

      for (const filePath of allowedFiles) {
        if (this.bridge.isCancelled(request.id)) {
          return this.cancelledResult(request.id, startedAt);
        }
        const ctx = await this.extractFileContext(request.id, filePath);
        contexts.push(ctx);
        sourceFingerprints.set(filePath, ctx.fingerprint);
      }

      if (this.bridge.isCancelled(request.id)) {
        return this.cancelledResult(request.id, startedAt);
      }

      const inference = await this.bridge.synthesizeWithLocalInference({
        requestId: request.id,
        locale: request.locale,
        userPrompt: prompt,
        untrustedDocuments: contexts.map((c) => ({
          fileName: c.fileName,
          excerpt: c.text,
        })),
      });

      if (this.bridge.isCancelled(request.id)) {
        return this.cancelledResult(request.id, startedAt);
      }

      const preview = buildPreviewArtifact({
        request,
        shortcut,
        contexts,
        modelText: inference?.text ?? null,
        defaultOutputDir: this.permissions.getDefaultOutputDirectory(),
        canWritePath: (candidate) => this.permissions.isPathAllowed(candidate, "write"),
      });

      const externalMatch =
        EXTERNAL_ACTION_PATTERNS.find((entry) => entry.regex.test(prompt)) ??
        (shortcut === "email" && /\b(send|envoyer)\b/i.test(prompt)
          ? EXTERNAL_ACTION_PATTERNS[0]
          : undefined);
      if (externalMatch) {
        const pendingAction = this.permissions.createPendingApproval({
          actionType: externalMatch.actionType,
          connectorId: externalMatch.connectorId,
          title:
            request.locale === "fr"
              ? "Approbation requise avant l'action externe"
              : "Approval required before external action",
          summary:
            request.locale === "fr"
              ? `Vérifiez l'action proposée (${externalMatch.actionType}) avant de l'exécuter.`
              : `Review the proposed action (${externalMatch.actionType}) before Cocoon proceeds.`,
          targetDescription:
            preview.emailDraft?.to.join(", ") ||
            preview.proposedOutputPath ||
            allowedFiles[0] ||
            externalMatch.connectorId,
          payloadPreview: preview.contentText.slice(0, 1200),
        });

        preview.pendingAction = pendingAction;
        this.previews.set(request.id, {
          request,
          preview,
          sourceFingerprints,
          createdAt: new Date().toISOString(),
        });
        this.approvalToTask.set(pendingAction.id, request.id);

        return {
          requestId: request.id,
          status: "needs_approval",
          preview,
          durationMs: Date.now() - startedAt,
        };
      }

      this.previews.set(request.id, {
        request,
        preview,
        sourceFingerprints,
        createdAt: new Date().toISOString(),
      });

      return {
        requestId: request.id,
        status: "completed",
        preview,
        durationMs: Date.now() - startedAt,
      };
    } catch (error) {
      return {
        requestId: request.id,
        status: "error",
        errorMessage: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - startedAt,
      };
    }
  }

  async cancelTask(requestId: string): Promise<void> {
    this.bridge.cancel(requestId);
  }

  async applyPreview(requestId: string, outputPath?: string): Promise<EditReceipt> {
    const stored = this.previews.get(requestId);
    if (!stored) {
      throw new Error(`No preview available for task "${requestId}". Run a task first.`);
    }

    const desiredPath =
      outputPath ??
      stored.preview.proposedOutputPath ??
      path.join(
        this.permissions.getDefaultOutputDirectory(),
        `cocoon-output-${Date.now()}.txt`,
      );

    const targetPath = this.permissions.assertPathAllowed(desiredPath, "write");
    const expectedFingerprint = stored.sourceFingerprints.get(targetPath) ?? null;
    const ext = path.extname(targetPath).toLowerCase();

    if (ext === ".docx") {
      const receipt = await this.tryApplyViaDocxAdapter(
        requestId,
        targetPath,
        stored,
        expectedFingerprint,
      );
      if (receipt) {
        this.permissions.recordReceipt(receipt);
        return receipt;
      }
    } else if (ext === ".xlsx" || ext === ".pptx") {
      const receipt = await this.tryApplyViaPythonAdapter(
        requestId,
        ext,
        targetPath,
        stored,
        expectedFingerprint,
      );
      if (receipt) {
        this.permissions.recordReceipt(receipt);
        return receipt;
      }
    }

    const safeTarget =
      ext === ".docx" || ext === ".xlsx" || ext === ".pptx"
        ? `${targetPath}.cocoon-draft.md`
        : targetPath;
    const finalAllowedPath = this.permissions.assertPathAllowed(safeTarget, "write");

    const fileContent =
      stored.preview.emailDraft && ext === ".eml"
        ? formatEmlContent(stored.preview.emailDraft)
        : stored.preview.contentText;

    const extraWarnings =
      finalAllowedPath !== targetPath
        ? [
            `Saved structured draft as "${path.basename(finalAllowedPath)}" because the native ${ext} writer is unavailable in this environment.`,
          ]
        : [];

    const receipt = await this.backups.writeAtomicWithBackup({
      targetPath: finalAllowedPath,
      content: fileContent,
      summary: `Saved "${path.basename(finalAllowedPath)}" (${stored.preview.title})`,
      expectedFingerprint:
        finalAllowedPath === targetPath ? expectedFingerprint : null,
      unsupportedWarnings: [...stored.preview.unsupportedWarnings, ...extraWarnings],
    });

    this.permissions.recordReceipt(receipt);
    return receipt;
  }

  async restoreRevision(revisionId: string): Promise<EditReceipt> {
    const existing = this.permissions.getRevision(revisionId);
    if (!existing) {
      throw new Error(`Revision "${revisionId}" was not found.`);
    }
    this.permissions.assertPathAllowed(existing.targetPath, "write");
    const restored = await this.backups.restoreFromReceipt(existing);
    this.permissions.recordReceipt(restored);
    return restored;
  }

  async decideApproval(decision: ApprovalDecision): Promise<TaskResult> {
    const startedAt = Date.now();
    const pending = this.permissions.consumePendingApproval(decision);
    const taskId = this.approvalToTask.get(decision.requestId) ?? decision.requestId;
    this.approvalToTask.delete(decision.requestId);

    if (!pending) {
      return {
        requestId: taskId,
        status: "error",
        errorMessage: "This approval request has already been handled or expired.",
        durationMs: Date.now() - startedAt,
      };
    }

    if (!decision.approved) {
      return {
        requestId: taskId,
        status: "cancelled",
        durationMs: Date.now() - startedAt,
      };
    }

    const stored = this.previews.get(taskId);

    if (pending.connectorId !== "local") {
      const connector = this.permissions
        .listConnectors()
        .find((c) => c.id === pending.connectorId);

      if (!connector?.connected) {
        if (pending.actionType === "send_email" && stored?.preview.emailDraft) {
          const emlPath = path.join(
            this.permissions.getDefaultOutputDirectory(),
            `approved-email-${Date.now()}.eml`,
          );
          const receipt = await this.backups.writeAtomicWithBackup({
            targetPath: emlPath,
            content: formatEmlContent(stored.preview.emailDraft),
            summary: `Saved approved email draft to "${path.basename(emlPath)}" (offline mode — no mail account connected).`,
          });
          this.permissions.recordReceipt(receipt);
          return {
            requestId: taskId,
            status: "completed",
            preview: {
              ...stored.preview,
              pendingAction: undefined,
              summary:
                stored.request.locale === "fr"
                  ? "Mode hors ligne : courriel approuvé enregistré en fichier .eml prêt à envoyer."
                  : "Offline mode: approved email saved as a ready-to-send .eml file.",
            },
            receipt,
            durationMs: Date.now() - startedAt,
          };
        }

        return {
          requestId: taskId,
          status: "error",
          errorMessage:
            stored?.request.locale === "fr"
              ? "Connexion facultative déconnectée : activez cette connexion dans « Connexions » pour exécuter cette action en ligne."
              : "Optional connection is disconnected. Enable it in Connections before running online actions.",
          durationMs: Date.now() - startedAt,
        };
      }

      const execOut = await this.bridge.runPythonAdapter(
        taskId,
        "connector_external_action",
        {
          connectorId: pending.connectorId,
          actionType: pending.actionType,
          toolName: pending.actionType,
          targetDescription: pending.targetDescription,
          payload: { content: pending.payloadPreview },
          decision,
        },
      );

      if (!execOut.ok) {
        return {
          requestId: taskId,
          status: "error",
          errorMessage:
            execOut.stderr || "Optional connector action could not be completed.",
          durationMs: Date.now() - startedAt,
        };
      }
    }

    return {
      requestId: taskId,
      status: "completed",
      preview: stored
        ? { ...stored.preview, pendingAction: undefined }
        : undefined,
      durationMs: Date.now() - startedAt,
    };
  }

  private getApprovedRootsForPath(filePath: string): string[] {
    const roots = this.permissions.listGrants().map((g) =>
      g.kind === "directory" ? g.path : path.dirname(g.path),
    );
    roots.push(this.bridge.paths.examplesDir);
    roots.push(path.join(this.permissions.getDataDir(), "outputs"));
    roots.push(path.dirname(filePath));
    return Array.from(new Set(roots));
  }

  private async ensurePythonGrant(
    requestId: string,
    targetPath: string,
    readOnly: boolean,
  ): Promise<void> {
    await this.bridge.runPythonAdapter(requestId, "policy_grant", {
      path: path.dirname(targetPath),
      kind: "directory",
      readOnly,
    });
  }

  private async extractFileContext(
    requestId: string,
    filePath: string,
  ): Promise<ExtractedFileContext> {
    const fileName = path.basename(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const fingerprint = this.backups.fingerprintFile(filePath);
    const warnings: string[] = [];
    const citations: Citation[] = [];
    let text = "";

    if (ext === ".docx") {
      const out = await this.bridge.runDocxCli(
        requestId,
        "word_read",
        this.getApprovedRootsForPath(filePath),
        { path: filePath },
      );
      const res = unwrapResult(out.json);
      if (out.ok && res) {
        const paragraphs = Array.isArray(res.paragraphs)
          ? res.paragraphs
              .map((p) => (typeof p === "string" ? p : (p as { text?: string })?.text ?? ""))
              .filter(Boolean)
              .join("\n")
          : "";
        text =
          typeof res.plainText === "string"
            ? res.plainText
            : typeof res.text === "string"
              ? res.text
              : paragraphs || out.stdout.slice(0, 12000);
        if (Array.isArray(res.unsupportedWarnings)) {
          warnings.push(
            ...res.unsupportedWarnings.filter((w): w is string => typeof w === "string"),
          );
        }
        citations.push({
          sourcePath: filePath,
          fileName,
          location: "Word document body",
          excerpt: text.slice(0, 220).replace(/\s+/g, " "),
        });
      } else {
        warnings.push(
          `Word document "${fileName}" queued with local metadata preview (${out.stderr || "Word adapter unavailable"}).`,
        );
        text = `[Word document: ${fileName}]`;
        citations.push({
          sourcePath: filePath,
          fileName,
          location: "file metadata",
          excerpt: fileName,
        });
      }
    } else if (ext === ".xlsx") {
      await this.ensurePythonGrant(requestId, filePath, true);
      const out = await this.bridge.runPythonAdapter(requestId, "excel_read", {
        path: filePath,
      });
      const res = unwrapResult(out.json);
      if (out.ok && res) {
        text = JSON.stringify(res, null, 2).slice(0, 12000);
        const sheetNames = Array.isArray(res.sheets)
          ? res.sheets
              .map((s) => (s as { name?: string })?.name)
              .filter(Boolean)
              .join(", ")
          : "workbook sheets";
        citations.push({
          sourcePath: filePath,
          fileName,
          location: sheetNames || "workbook sheets",
          excerpt: text.slice(0, 220).replace(/\s+/g, " "),
        });
      } else {
        warnings.push(`Spreadsheet "${fileName}" inspected with limited metadata.`);
        text = `[Excel workbook: ${fileName}]`;
      }
    } else if (ext === ".pptx") {
      await this.ensurePythonGrant(requestId, filePath, true);
      const out = await this.bridge.runPythonAdapter(requestId, "pptx_read", {
        path: filePath,
      });
      const res = unwrapResult(out.json);
      if (out.ok && res) {
        const slides = Array.isArray(res.slides) ? res.slides : [];
        const slideLines = slides.map((s, idx) => {
          const slideObj = s as { title?: string; texts?: string[] };
          const parts = [slideObj.title, ...(slideObj.texts ?? [])].filter(Boolean);
          return `Slide ${idx + 1}: ${parts.join(" | ")}`;
        });
        text = (slideLines.join("\n") || JSON.stringify(res, null, 2)).slice(0, 12000);
        citations.push({
          sourcePath: filePath,
          fileName,
          location: slides.length > 0 ? `slides 1-${slides.length}` : "slide deck",
          excerpt: text.slice(0, 220).replace(/\s+/g, " "),
        });
      } else {
        warnings.push(`Presentation "${fileName}" inspected with limited metadata.`);
        text = `[PowerPoint deck: ${fileName}]`;
      }
    } else if ([".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff"].includes(ext)) {
      await this.ensurePythonGrant(requestId, filePath, true);
      const out = await this.bridge.runPythonAdapter(requestId, "docs_extract_and_ocr", {
        path: filePath,
        lang: "eng+fra",
        maxOcrPages: 10,
      });
      const res = unwrapResult(out.json);
      if (out.ok && res) {
        const pages = Array.isArray(res.pages) ? res.pages : [];
        const pageTexts = pages
          .map((p, idx) => {
            const pObj = p as { pageNumber?: number; text?: string };
            return `[Page ${pObj.pageNumber ?? idx + 1}]\n${pObj.text ?? ""}`;
          })
          .join("\n\n");
        text = (
          typeof res.fullText === "string"
            ? res.fullText
            : typeof res.text === "string"
              ? res.text
              : pageTexts || out.stdout
        ).slice(0, 12000);
        if (Array.isArray(res.citations) && res.citations.length > 0) {
          for (const rawCit of res.citations.slice(0, 6)) {
            const c = rawCit as Partial<Citation>;
            citations.push({
              sourcePath: c.sourcePath ?? filePath,
              fileName: c.fileName ?? fileName,
              location: c.location ?? "page 1",
              excerpt: (c.excerpt ?? text.slice(0, 180)).replace(/\s+/g, " "),
            });
          }
        } else {
          citations.push({
            sourcePath: filePath,
            fileName,
            location: ext === ".pdf" ? "page 1" : "OCR scan page 1",
            excerpt: text.slice(0, 220).replace(/\s+/g, " "),
          });
        }
      } else {
        warnings.push(
          `Document "${fileName}" could not be extracted via Python OCR adapter (${out.stderr || "unavailable"}).`,
        );
        text = `[Document: ${fileName}]`;
      }
    } else if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, "utf-8");
      text = raw.slice(0, 16000);
      const lines = text.split(/\r?\n/);
      citations.push({
        sourcePath: filePath,
        fileName,
        location: `lines 1-${Math.min(lines.length, 40)}`,
        excerpt: text.slice(0, 220).replace(/\s+/g, " "),
      });
    }

    return {
      filePath,
      fileName,
      extension: ext,
      text,
      citations,
      warnings,
      fingerprint,
    };
  }

  private async tryApplyViaDocxAdapter(
    requestId: string,
    targetPath: string,
    stored: StoredPreview,
    expectedFingerprint: FileFingerprint | null,
  ): Promise<EditReceipt | null> {
    return this.backups.withFileLock(targetPath, async () => {
      this.backups.assertNotStale(targetPath, expectedFingerprint);
      const revisionId = `rev-${Date.now()}`;
      const { backupPath, previousSha256 } = this.backups.createBackupIfExists(
        targetPath,
        revisionId,
      );

      const blocks = stored.preview.contentText
        .split(/\n{2,}/)
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) =>
          chunk.startsWith("### ")
            ? { type: "heading", level: 2, text: chunk.slice(4) }
            : { type: "paragraph", text: chunk },
        );

      const out = await this.bridge.runDocxCli(
        requestId,
        "word_create",
        this.getApprovedRootsForPath(targetPath),
        {
          targetPath,
          spec: {
            title: stored.preview.title,
            blocks:
              blocks.length > 0
                ? blocks
                : [{ type: "paragraph", text: stored.preview.contentText }],
          },
          options: {
            expectedSha256: expectedFingerprint?.sha256 ?? null,
            summary: stored.preview.title,
          },
        },
      );
      if (!out.ok || !fs.existsSync(targetPath)) {
        return null;
      }
      const fp = this.backups.fingerprintFile(targetPath);
      return {
        targetPath,
        backupPath,
        revisionId,
        previousSha256,
        newSha256: fp?.sha256 ?? "",
        createdAt: new Date().toISOString(),
        summary: `Saved Word document "${path.basename(targetPath)}"`,
        unsupportedWarnings: stored.preview.unsupportedWarnings,
      };
    });
  }

  private async tryApplyViaPythonAdapter(
    requestId: string,
    ext: string,
    targetPath: string,
    stored: StoredPreview,
    expectedFingerprint: FileFingerprint | null,
  ): Promise<EditReceipt | null> {
    const command = ext === ".xlsx" ? "excel_create_or_edit" : "pptx_create_or_edit";
    await this.ensurePythonGrant(requestId, targetPath, false);

    return this.backups.withFileLock(targetPath, async () => {
      this.backups.assertNotStale(targetPath, expectedFingerprint);
      const revisionId = `rev-${Date.now()}`;
      const { backupPath, previousSha256 } = this.backups.createBackupIfExists(
        targetPath,
        revisionId,
      );

      const lines = stored.preview.contentText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 40);

      const spec =
        ext === ".xlsx"
          ? {
              sheets: [
                {
                  name: "Summary",
                  rows: [
                    ["Cocoon Summary", stored.preview.title],
                    ...lines.map((line, idx) => [`Line ${idx + 1}`, line]),
                  ],
                },
              ],
            }
          : {
              slides: [
                {
                  title: stored.preview.title,
                  bullets: lines.slice(0, 8),
                },
              ],
            };

      const out = await this.bridge.runPythonAdapter(requestId, command, {
        path: targetPath,
        spec,
        expectedSha256: expectedFingerprint?.sha256 ?? null,
      });
      if (!out.ok || !fs.existsSync(targetPath)) {
        return null;
      }
      const fp = this.backups.fingerprintFile(targetPath);
      return {
        targetPath,
        backupPath,
        revisionId,
        previousSha256,
        newSha256: fp?.sha256 ?? "",
        createdAt: new Date().toISOString(),
        summary: `Saved ${ext === ".xlsx" ? "Excel workbook" : "PowerPoint deck"} "${path.basename(targetPath)}"`,
        unsupportedWarnings: stored.preview.unsupportedWarnings,
      };
    });
  }

  private cancelledResult(requestId: string, startedAt: number): TaskResult {
    return {
      requestId,
      status: "cancelled",
      durationMs: Date.now() - startedAt,
    };
  }
}
