import fs from "node:fs";
import path from "node:path";
import type {
  ApprovalDecision,
  EditReceipt,
  PendingApprovalRequest,
  PreviewArtifact,
  TaskRequest,
  TaskResult,
  TaskShortcut,
  TaskStreamEvent,
} from "@cocoon/shared";
import type { AdapterBridge } from "./adapterBridge.js";
import {
  buildPreviewFromToolProposal,
  runDesktopLiveToolLoop,
  type ProposedToolAction,
} from "./liveToolLoop.js";
import type { FileFingerprint, LocalBackupManager } from "./localBackup.js";
import type { PermissionStore } from "./permissions.js";
import {
  buildPreviewArtifact,
  formatEmlContent,
  inferShortcut,
  type ExtractedFileContext,
} from "./previewBuilder.js";
import {
  buildDocxCreateBlocks,
  buildFolderSearchPreview,
  buildPythonOfficeSpec,
  buildWordComparePreview,
  extractFileContextWithBridge,
  extractSearchQuery,
  findMatchingDirectoryGrant,
  normalizeFilesystemPath,
  shouldRunFolderSearch,
  shouldRunWordCompare,
  unwrapAdapterResult,
} from "./workflowHelpers.js";

interface StoredPreview {
  request: TaskRequest;
  preview: PreviewArtifact;
  sourceFingerprints: Map<string, FileFingerprint | null>;
  wordCompare?: { originalPath: string; revisedPath: string };
  proposedToolAction?: ProposedToolAction;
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

  async runTask(
    request: TaskRequest,
    onStreamEvent?: (event: TaskStreamEvent) => void,
  ): Promise<TaskResult> {
    const startedAt = Date.now();
    this.bridge.clearCancellation(request.id);
    this.permissions.markOnboardingComplete();
    const emitStream = (partial: Omit<TaskStreamEvent, "requestId" | "timestamp">) => {
      onStreamEvent?.({
        requestId: request.id,
        timestamp: new Date().toISOString(),
        ...partial,
      });
    };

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

      emitStream({ phase: "starting" });
      const allowedFiles = request.selectedFiles.map((filePath) =>
        this.permissions.assertPathAllowed(filePath, "read"),
      );
      const shortcut = inferShortcut(request);

      if (shouldRunWordCompare(prompt, allowedFiles)) {
        const compareRes = await this.runWordCompareWorkflow(
          request,
          shortcut,
          allowedFiles[0],
          allowedFiles[1],
          startedAt,
        );
        emitStream({ phase: "done" });
        return compareRes;
      }

      const approvedFolders = this.permissions
        .listGrants()
        .filter((g) => g.kind === "directory");
      if (shouldRunFolderSearch({ shortcut, prompt, allowedFiles, approvedFolders })) {
        const searchRes = await this.runFolderSearchWorkflow(
          request,
          shortcut,
          approvedFolders.map((g) => g.path),
          startedAt,
        );
        emitStream({ phase: "done" });
        return searchRes;
      }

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

      const untrustedDocuments = contexts.map((c) => ({ fileName: c.fileName, excerpt: c.text }));
      let modelText: string | null = null;
      let proposedToolAction: ProposedToolAction | undefined;
      let extraCitations: PreviewArtifact["citations"] = [];
      let forcedApproval: { toolName: string; reason: string; arguments: Record<string, unknown> } | undefined;

      const warmSession = await this.bridge.acquireWarmLlamaSession(request.id);
      if (warmSession) {
        try {
          const loopOut = await runDesktopLiveToolLoop({
            requestId: request.id,
            locale: request.locale,
            userPrompt: prompt,
            untrustedDocuments,
            runtime: warmSession.runtime,
            runLoopFn: warmSession.runLoopFn,
            bridge: this.bridge,
            permissions: this.permissions,
            getApprovedRoots: () => this.getApprovedRootsForPath(),
            ensurePythonGrant: (reqId, target, ro) => this.ensurePythonGrant(reqId, target, ro),
            maxTokens: warmSession.maxOutputTokens,
            signal: warmSession.signal,
            onStreamEvent,
          });
          if (loopOut.status === "cancelled" || this.bridge.isCancelled(request.id)) {
            return this.cancelledResult(request.id, startedAt);
          }
          modelText = loopOut.text || null;
          proposedToolAction = loopOut.proposedToolAction;
          extraCitations = loopOut.extraCitations;
          forcedApproval = loopOut.approvalRequired;
        } finally {
          warmSession.release();
        }
      } else {
        const inference = await this.bridge.synthesizeWithLocalInference({
          requestId: request.id,
          locale: request.locale,
          userPrompt: prompt,
          untrustedDocuments,
          onStreamEvent,
        });
        if (this.bridge.isCancelled(request.id)) {
          return this.cancelledResult(request.id, startedAt);
        }
        modelText = inference?.text ?? null;
      }

      emitStream({ phase: "finalizing" });
      const preview = proposedToolAction
        ? buildPreviewFromToolProposal({
            request,
            shortcut,
            proposal: proposedToolAction,
            contexts,
            extraCitations,
            defaultOutputDir: this.permissions.getDefaultOutputDirectory(),
            canWritePath: (candidate) => this.permissions.isPathAllowed(candidate, "write"),
          })
        : buildPreviewArtifact({
            request,
            shortcut,
            contexts,
            modelText,
            defaultOutputDir: this.permissions.getDefaultOutputDirectory(),
            canWritePath: (candidate) => this.permissions.isPathAllowed(candidate, "write"),
          });
      if (!proposedToolAction && extraCitations.length > 0) {
        preview.citations = [...preview.citations, ...extraCitations];
      }

      const finalResult = this.finalizePreviewResult({
        request,
        shortcut,
        allowedFiles,
        preview,
        sourceFingerprints,
        proposedToolAction,
        forcedApproval,
        startedAt,
      });
      emitStream({ phase: "done" });
      return finalResult;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      emitStream({ phase: "error", message: msg });
      return {
        requestId: request.id,
        status: "error",
        errorMessage: msg,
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
      path.join(this.permissions.getDefaultOutputDirectory(), `cocoon-output-${Date.now()}.txt`);
    const targetPath = this.permissions.assertPathAllowed(desiredPath, "write");
    const expectedFingerprint = stored.sourceFingerprints.get(targetPath) ?? null;
    const ext = path.extname(targetPath).toLowerCase();

    let nativeReceipt: EditReceipt | null = null;
    if (ext === ".docx" && stored.wordCompare) {
      nativeReceipt = await this.tryApplyWordCompare(requestId, targetPath, stored, expectedFingerprint);
    } else if (ext === ".docx") {
      nativeReceipt = await this.tryApplyViaDocxAdapter(requestId, targetPath, stored, expectedFingerprint);
    } else if (ext === ".xlsx" || ext === ".pptx") {
      nativeReceipt = await this.tryApplyViaPythonAdapter(requestId, ext, targetPath, stored, expectedFingerprint);
    }
    if (nativeReceipt) {
      this.permissions.recordReceipt(nativeReceipt);
      return nativeReceipt;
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
        ? [`Saved structured draft as "${path.basename(finalAllowedPath)}" because the native ${ext} writer is unavailable in this environment.`]
        : [];

    const receipt = await this.backups.writeAtomicWithBackup({
      targetPath: finalAllowedPath,
      content: fileContent,
      summary: `Saved "${path.basename(finalAllowedPath)}" (${stored.preview.title})`,
      expectedFingerprint: finalAllowedPath === targetPath ? expectedFingerprint : null,
      unsupportedWarnings: [...stored.preview.unsupportedWarnings, ...extraWarnings],
    });
    this.permissions.recordReceipt(receipt);
    return receipt;
  }

  async restoreRevision(revisionId: string): Promise<EditReceipt> {
    const existing = this.permissions.getRevision(revisionId);
    if (!existing) throw new Error(`Revision "${revisionId}" was not found.`);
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
      return { requestId: taskId, status: "cancelled", durationMs: Date.now() - startedAt };
    }

    const stored = this.previews.get(taskId);
    if (pending.connectorId !== "local") {
      const connector = this.permissions.listConnectors().find((c) => c.id === pending.connectorId);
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

      const execOut = await this.bridge.runPythonAdapter(taskId, "connector_external_action", {
        connectorId: pending.connectorId,
        actionType: pending.actionType,
        toolName: pending.actionType,
        targetDescription: pending.targetDescription,
        payload: { content: pending.payloadPreview },
        decision,
      });
      if (!execOut.ok) {
        return {
          requestId: taskId,
          status: "error",
          errorMessage: execOut.stderr || "Optional connector action could not be completed.",
          durationMs: Date.now() - startedAt,
        };
      }
    }

    return {
      requestId: taskId,
      status: "completed",
      preview: stored ? { ...stored.preview, pendingAction: undefined } : undefined,
      durationMs: Date.now() - startedAt,
    };
  }

  private async runWordCompareWorkflow(
    request: TaskRequest,
    shortcut: TaskShortcut,
    originalPath: string,
    revisedPath: string,
    startedAt: number,
  ): Promise<TaskResult> {
    if (this.bridge.isCancelled(request.id)) return this.cancelledResult(request.id, startedAt);

    const sourceFingerprints = new Map<string, FileFingerprint | null>([
      [originalPath, this.backups.fingerprintFile(originalPath)],
      [revisedPath, this.backups.fingerprintFile(revisedPath)],
    ]);

    const out = await this.bridge.runDocxCli(
      request.id,
      "word_compare",
      this.getApprovedRootsForPath(originalPath),
      { originalPath, revisedPath },
    );
    if (this.bridge.isCancelled(request.id)) return this.cancelledResult(request.id, startedAt);

    const res = unwrapAdapterResult(out.json);
    if (!out.ok || !res) {
      return {
        requestId: request.id,
        status: "error",
        errorMessage: out.stderr || "Word document comparison failed via @cocoon/adapter-docx.",
        durationMs: Date.now() - startedAt,
      };
    }

    const preview = buildWordComparePreview({
      request,
      originalPath,
      revisedPath,
      result: res,
      defaultOutputDir: this.permissions.getDefaultOutputDirectory(),
    });
    return this.finalizePreviewResult({
      request,
      shortcut,
      allowedFiles: [originalPath, revisedPath],
      preview,
      sourceFingerprints,
      wordCompare: { originalPath, revisedPath },
      startedAt,
    });
  }

  private async runFolderSearchWorkflow(
    request: TaskRequest,
    shortcut: TaskShortcut,
    approvedFolderPaths: string[],
    startedAt: number,
  ): Promise<TaskResult> {
    const warnings: string[] = [];
    const indexedFolders: string[] = [];
    let indexedFilesCount = 0;
    let skippedUnchangedCount = 0;

    for (const folderPath of approvedFolderPaths) {
      if (this.bridge.isCancelled(request.id)) return this.cancelledResult(request.id, startedAt);
      if (!fs.existsSync(folderPath)) {
        warnings.push(`Approved folder not found on disk: ${folderPath}`);
        continue;
      }
      await this.ensurePythonGrant(request.id, folderPath, true);
      const idxOut = await this.bridge.runPythonAdapter(request.id, "docs_index_folder", {
        folderPath,
        lang: "eng+fra",
        maxOcrPages: 10,
        recursive: true,
      });
      if (this.bridge.isCancelled(request.id)) return this.cancelledResult(request.id, startedAt);

      const idxRes = unwrapAdapterResult(idxOut.json);
      if (idxOut.ok && idxRes) {
        indexedFolders.push(folderPath);
        indexedFilesCount += Number(idxRes.indexedFiles ?? 0);
        skippedUnchangedCount += Number(idxRes.skippedUnchanged ?? 0);
        if (Array.isArray(idxRes.unsupportedWarnings)) {
          warnings.push(
            ...idxRes.unsupportedWarnings.filter((w): w is string => typeof w === "string" && w.length > 0),
          );
        }
      } else {
        warnings.push(`Could not index folder "${path.basename(folderPath)}": ${idxOut.stderr || "indexing failed"}.`);
      }
    }

    const cleanedQuery = extractSearchQuery(request.prompt);
    const runSearch = async (query: string) => {
      const out = await this.bridge.runPythonAdapter(request.id, "docs_search", { query, limit: 8 });
      const res = unwrapAdapterResult(out.json);
      const list = Array.isArray(res?.results)
        ? (res.results as Array<Record<string, unknown>>)
        : Array.isArray(res?.citations)
          ? (res.citations as Array<Record<string, unknown>>)
          : [];
      return { out, list };
    };

    let searchQuery = cleanedQuery;
    let { out: searchOut, list: rawResults } = await runSearch(searchQuery);
    if (this.bridge.isCancelled(request.id)) return this.cancelledResult(request.id, startedAt);

    if (searchOut.ok && rawResults.length === 0 && cleanedQuery !== request.prompt.trim()) {
      searchQuery = request.prompt.trim();
      ({ out: searchOut, list: rawResults } = await runSearch(searchQuery));
    }
    if (!searchOut.ok) {
      return {
        requestId: request.id,
        status: "error",
        errorMessage: searchOut.stderr || "Local folder search failed.",
        durationMs: Date.now() - startedAt,
      };
    }

    const preview = buildFolderSearchPreview({
      request,
      query: searchQuery,
      results: rawResults,
      indexedFolders,
      indexedFilesCount,
      skippedUnchangedCount,
      warnings,
      defaultOutputDir: this.permissions.getDefaultOutputDirectory(),
      isPathAllowed: (candidate) => this.permissions.isPathAllowed(candidate, "read"),
    });
    return this.finalizePreviewResult({
      request,
      shortcut,
      allowedFiles: [],
      preview,
      sourceFingerprints: new Map(),
      startedAt,
    });
  }

  private finalizePreviewResult(params: {
    request: TaskRequest;
    shortcut: TaskShortcut;
    allowedFiles: string[];
    preview: PreviewArtifact;
    sourceFingerprints: Map<string, FileFingerprint | null>;
    wordCompare?: { originalPath: string; revisedPath: string };
    proposedToolAction?: ProposedToolAction;
    forcedApproval?: { toolName: string; reason: string; arguments: Record<string, unknown> };
    startedAt: number;
  }): TaskResult {
    const {
      request, shortcut, allowedFiles, preview, sourceFingerprints,
      wordCompare, proposedToolAction, forcedApproval, startedAt,
    } = params;
    const prompt = request.prompt.trim();
    const externalMatch =
      (forcedApproval
        ? { actionType: "send_email" as const, connectorId: "google_workspace" as const }
        : undefined) ??
      EXTERNAL_ACTION_PATTERNS.find((entry) => entry.regex.test(prompt)) ??
      (shortcut === "email" && /\b(send|envoyer)\b/i.test(prompt) ? EXTERNAL_ACTION_PATTERNS[0] : undefined);

    if (externalMatch) {
      const pendingAction = this.permissions.createPendingApproval({
        actionType: externalMatch.actionType,
        connectorId: externalMatch.connectorId,
        title:
          request.locale === "fr"
            ? "Approbation requise avant l'action externe"
            : "Approval required before external action",
        summary:
          forcedApproval?.reason ??
          (request.locale === "fr"
            ? `Vérifiez l'action proposée (${externalMatch.actionType}) avant de l'exécuter.`
            : `Review the proposed action (${externalMatch.actionType}) before Cocoon proceeds.`),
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
        wordCompare,
        proposedToolAction,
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
      wordCompare,
      proposedToolAction,
      createdAt: new Date().toISOString(),
    });
    return { requestId: request.id, status: "completed", preview, durationMs: Date.now() - startedAt };
  }

  /**
   * Least-privilege roots for `@cocoon/adapter-docx` (`PathGuard` supports both file and directory roots).
   * Passes ONLY explicit grants from PermissionStore (single-file grants stay single-file, NEVER expanded to parent dir),
   * plus bundled examples and Cocoon's own outputs folder.
   */
  private getApprovedRootsForPath(_filePath?: string): string[] {
    const roots = this.permissions.listGrants().map((g) => g.path);
    if (this.bridge.paths.examplesDir) roots.push(this.bridge.paths.examplesDir);
    roots.push(path.join(this.permissions.getDataDir(), "outputs"));
    return Array.from(new Set(roots));
  }

  /**
   * Mirrors least-privilege permission into Python's PathPolicy:
   * - If a matching directory grant exists, grants that exact directory.
   * - Otherwise grants `kind: "file"` for `targetPath` itself, NEVER expanding to `path.dirname(targetPath)`.
   */
  private async ensurePythonGrant(
    requestId: string,
    targetPath: string,
    readOnly: boolean,
  ): Promise<void> {
    const matchingDir = findMatchingDirectoryGrant(targetPath, this.permissions.listGrants(), !readOnly);
    if (matchingDir) {
      await this.bridge.runPythonAdapter(requestId, "policy_grant", {
        path: matchingDir.path,
        kind: "directory",
        readOnly: readOnly || matchingDir.readOnly,
      });
      return;
    }

    const normalizedTarget = normalizeFilesystemPath(targetPath);
    const isExistingDir =
      fs.existsSync(normalizedTarget) && fs.statSync(normalizedTarget).isDirectory();
    await this.bridge.runPythonAdapter(requestId, "policy_grant", {
      path: normalizedTarget,
      kind: isExistingDir ? "directory" : "file",
      readOnly,
    });
  }

  private async extractFileContext(
    requestId: string,
    filePath: string,
  ): Promise<ExtractedFileContext> {
    return extractFileContextWithBridge({
      requestId,
      filePath,
      bridge: this.bridge,
      backups: this.backups,
      getApprovedRoots: (fp) => this.getApprovedRootsForPath(fp),
      ensurePythonGrant: (reqId, target, ro) => this.ensurePythonGrant(reqId, target, ro),
    });
  }

  private async tryApplyWordCompare(
    requestId: string,
    targetPath: string,
    stored: StoredPreview,
    expectedFingerprint: FileFingerprint | null,
  ): Promise<EditReceipt | null> {
    if (!stored.wordCompare) return null;
    const { originalPath, revisedPath } = stored.wordCompare;
    return this.backups.withFileLock(targetPath, async () => {
      this.backups.assertNotStale(targetPath, expectedFingerprint);
      const revisionId = `rev-${Date.now()}`;
      const { backupPath, previousSha256 } = this.backups.createBackupIfExists(targetPath, revisionId);
      const out = await this.bridge.runDocxCli(
        requestId,
        "word_compare",
        this.getApprovedRootsForPath(targetPath),
        { originalPath, revisedPath, outputPath: targetPath },
      );
      if (!out.ok || !fs.existsSync(targetPath)) return null;
      const res = unwrapAdapterResult(out.json);
      const adapterWarnings = Array.isArray(res?.unsupportedWarnings)
        ? res.unsupportedWarnings.filter((w): w is string => typeof w === "string")
        : [];
      const fp = this.backups.fingerprintFile(targetPath);
      return {
        targetPath,
        backupPath,
        revisionId,
        previousSha256,
        newSha256: fp?.sha256 ?? "",
        createdAt: new Date().toISOString(),
        summary: `Saved redlined Word comparison "${path.basename(targetPath)}"`,
        unsupportedWarnings: Array.from(new Set([...stored.preview.unsupportedWarnings, ...adapterWarnings])),
      };
    });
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
      const { backupPath, previousSha256 } = this.backups.createBackupIfExists(targetPath, revisionId);
      const docxSpec =
        stored.proposedToolAction?.toolName === "word_create" &&
        Array.isArray(stored.proposedToolAction.arguments.paragraphs)
          ? {
              title: String(stored.proposedToolAction.arguments.title || stored.preview.title),
              blocks: [
                {
                  kind: "heading",
                  level: 1,
                  text: String(stored.proposedToolAction.arguments.title || stored.preview.title),
                },
                ...stored.proposedToolAction.arguments.paragraphs
                  .map((p) => String(p ?? "").trim())
                  .filter(Boolean)
                  .map((text) => ({ kind: "paragraph", text })),
              ],
            }
          : {
              title: stored.preview.title,
              blocks: buildDocxCreateBlocks(stored.preview.contentText),
            };
      const out = await this.bridge.runDocxCli(
        requestId,
        "word_create",
        this.getApprovedRootsForPath(targetPath),
        {
          targetPath,
          spec: docxSpec,
          options: {
            expectedSha256: expectedFingerprint?.sha256 ?? previousSha256 ?? null,
            summary: stored.preview.title,
          },
        },
      );
      if (!out.ok || !fs.existsSync(targetPath)) return null;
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
      const { backupPath, previousSha256 } = this.backups.createBackupIfExists(targetPath, revisionId);
      let officeSpec = buildPythonOfficeSpec(ext, stored.preview.title, stored.preview.contentText);
      if (ext === ".xlsx" && stored.proposedToolAction?.toolName === "excel_create_or_edit") {
        const a = stored.proposedToolAction.arguments;
        if (Array.isArray(a.headers) && Array.isArray(a.rows)) {
          officeSpec = {
            summary: String(a.title || stored.preview.title),
            sheets: [
              {
                name: "Summary",
                headers: a.headers.map((h) => String(h ?? "")),
                rows: a.rows,
              },
            ],
          };
        }
      } else if (ext === ".pptx" && stored.proposedToolAction?.toolName === "pptx_create_or_edit") {
        const a = stored.proposedToolAction.arguments;
        if (Array.isArray(a.slides) && a.slides.length > 0) {
          officeSpec = {
            title: String(a.title || stored.preview.title),
            slides: a.slides,
          };
        }
      }
      const out = await this.bridge.runPythonAdapter(requestId, command, {
        path: targetPath,
        spec: officeSpec,
        expectedSha256: expectedFingerprint?.sha256 ?? previousSha256 ?? null,
      });
      if (!out.ok || !fs.existsSync(targetPath)) return null;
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
    return { requestId, status: "cancelled", durationMs: Date.now() - startedAt };
  }
}
