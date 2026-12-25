import { Menu, Plugin, Setting, showMessage, type SiYuanProtyle } from "siyuan";
import {
  getPlansUrl,
  hasActivePro,
  isFreeTrial,
  refreshAccount,
  sendSignInCode,
  verifySignInCode,
} from "./account";
import { decodeAudioToMono16k, startMicRecording, type MicRecordingSession } from "./audio";
import { LocalSpeechEngine, type BinaryCacheAdapter, type SpeechProgress } from "./speech-engine";
import {
  addWord,
  extractWorkspaceWords,
  formatTranscriptMarkdown,
  normalizeTexts,
  normalizeWords,
  parseCustomWordsLines,
  parseTemplatesLines,
  polish,
  serializeCustomWordsLines,
  serializeTemplatesLines,
  writeMine,
} from "./text-processing";
import {
  AUDIO_ACCEPT,
  COMMON_LANGUAGES,
  DEFAULT_SETTINGS,
  FREE_LIMITS,
  ORT_WASM,
  PRO_LIMITS,
  SPEECH_MODELS,
  YAP_LINKS,
  type CustomWord,
  type ModelTier,
  type YapSiYuanSettings,
} from "./types";

const STORAGE_FILE = "yap-siyuan-settings.json";
const ICON_ID = "iconYapMic";
const ICON_SVG = `<symbol id="${ICON_ID}" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></symbol>`;

const CACHE_NAME = "yap-siyuan-runtime-v1";
const CACHE_KEY = "https://yapapp.cc/dictation/vendor/ort/ort-wasm-simd-threaded.wasm";
const IDB_NAME = "yap-siyuan-cache";
const IDB_STORE = "binaries";

function escapeHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatMsg(template: string, vars?: Record<string, string | number>): string {
  let out = String(template || "");
  for (const [k, v] of Object.entries(vars || {})) {
    out = out.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
  }
  return out;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function createBrowserCacheAdapter(): BinaryCacheAdapter {
  return {
    async readCachedWasm(): Promise<ArrayBuffer | null> {
      try {
        if (typeof caches !== "undefined") {
          const cache = await caches.open(CACHE_NAME);
          const hit = await cache.match(CACHE_KEY);
          if (hit) return await hit.arrayBuffer();
        }
      } catch {
        // Fall through to IndexedDB.
      }
      try {
        const db = await openCacheDb();
        if (!db) return null;
        return await new Promise<ArrayBuffer | null>((resolve) => {
          const tx = db.transaction(IDB_STORE, "readonly");
          const getReq = tx.objectStore(IDB_STORE).get(ORT_WASM.filename);
          getReq.onsuccess = () => {
            db.close();
            resolve(getReq.result instanceof ArrayBuffer ? getReq.result : null);
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        });
      } catch {
        return null;
      }
    },
    async writeCachedWasm(bytes: ArrayBuffer): Promise<void> {
      try {
        if (typeof caches !== "undefined") {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(
            CACHE_KEY,
            new Response(bytes.slice(0), {
              headers: { "Content-Type": "application/wasm" },
            })
          );
          return;
        }
      } catch {
        // Fall through to IndexedDB.
      }
      try {
        const db = await openCacheDb();
        if (!db) return;
        await new Promise<void>((resolve) => {
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).put(bytes.slice(0), ORT_WASM.filename);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            resolve();
          };
        });
      } catch {
        // Ignore cache write errors; runtime remains functional in memory.
      }
    },
    async downloadBinary(url: string): Promise<ArrayBuffer> {
      const res = await fetch(url, { mode: "cors" });
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching speech runtime.`);
      return await res.arrayBuffer();
    },
  };
}

export default class YapSiYuanPlugin extends Plugin {
  private settings: YapSiYuanSettings = { ...DEFAULT_SETTINGS };
  private engine: LocalSpeechEngine = new LocalSpeechEngine(createBrowserCacheAdapter());
  private recording: MicRecordingSession | null = null;
  private busy = false;
  private topBarEl: HTMLElement | null = null;
  private activeProtyle: SiYuanProtyle | null = null;
  private workspaceWords: CustomWord[] = [];
  private lastProgressNotice = "";

  private t(key: string, fallback: string, vars?: Record<string, string | number>): string {
    const raw = this.i18n && typeof this.i18n[key] === "string" ? this.i18n[key] : fallback;
    return formatMsg(raw, vars);
  }

  private isPro(): boolean {
    return hasActivePro(this.settings.account);
  }

  private activeLimits() {
    return this.isPro() ? PRO_LIMITS : FREE_LIMITS;
  }

  private effectiveWords(): CustomWord[] {
    const limits = this.activeLimits();
    const custom = normalizeWords(this.settings.customWords).slice(0, limits.words);
    if (!this.settings.useWorkspaceWords) return custom;
    const workspace = this.workspaceWords.slice(0, limits.workspaceWords);
    return normalizeWords([...custom, ...workspace]);
  }

  private applyTextPipeline(raw: string, language: string): string {
    const cleaned = polish(raw, {
      language,
      applyCommands: this.settings.spokenPunctuation,
      removeFillers: this.settings.removeFillers,
      autoPunctuate: this.settings.autoPunctuate,
    });
    if (!cleaned) return "";
    const limits = this.activeLimits();
    return writeMine(cleaned, {
      words: this.effectiveWords(),
      texts: normalizeTexts(this.settings.savedTexts).slice(0, limits.savedTexts),
    });
  }

  private updateTopBarState(mode: "idle" | "recording" | "working") {
    if (!this.topBarEl) return;
    this.topBarEl.classList.toggle("yap-topbar-recording", mode === "recording");
    this.topBarEl.classList.toggle("yap-topbar-working", mode === "working");
    const tip =
      mode === "recording"
        ? this.t("topBarRecording", "Yap: Recording... click to stop and insert")
        : mode === "working"
          ? this.t("topBarWorking", "Yap: Transcribing locally...")
          : this.t("topBarTooltip", "Yap: Start or stop offline voice dictation");
    this.topBarEl.setAttribute("aria-label", tip);
    this.topBarEl.setAttribute("title", tip);
  }

  async onload(): Promise<void> {
    this.addIcons(ICON_SVG);
    await this.loadSettings();
    this.registerSlashCommands();
    this.registerCommands();
    this.initSettings();

    this.topBarEl = this.addTopBar({
      icon: ICON_ID,
      title: this.t("topBarTooltip", "Yap: Start or stop offline voice dictation"),
      position: "right",
      callback: (event: MouseEvent) => {
        if (event && event.shiftKey) {
          this.openTopBarMenu(event);
          return;
        }
        void this.toggleDictation(null);
      },
    });

    if (this.topBarEl) {
      this.topBarEl.addEventListener("contextmenu", (event: MouseEvent) => {
        event.preventDefault();
        this.openTopBarMenu(event);
      });
    }

    // Load local workspace document titles in the background (localhost kernel API only).
    if (this.settings.useWorkspaceWords) {
      void this.refreshWorkspaceVocabulary(false);
    }

    // Silently refresh optional Yap Pro lease only if the user explicitly signed in and checkAgainAt passed.
    if (this.settings.account && Date.now() >= this.settings.account.checkAgainAt) {
      void refreshAccount(this.settings.account).then(async (next) => {
        if (next !== this.settings.account) {
          this.settings.account = next;
          await this.persistSettings();
          this.initSettings();
        }
      });
    }
  }

  onunload(): void {
    if (this.recording) {
      this.recording.cancel();
      this.recording = null;
    }
    this.engine.dispose();
  }

  private async loadSettings(): Promise<void> {
    try {
      const saved = await this.loadData(STORAGE_FILE);
      if (saved && typeof saved === "object") {
        const data = saved as Partial<YapSiYuanSettings>;
        this.settings = {
          ...DEFAULT_SETTINGS,
          ...data,
          customWords: normalizeWords(data.customWords),
          savedTexts: normalizeTexts(data.savedTexts),
          modelTier: data.modelTier === "tiny" ? "tiny" : "base",
        };
        return;
      }
    } catch {
      // First run or unreadable storage; keep defaults.
    }
    // Default language smartly for Chinese vs non-Chinese SiYuan UI locales.
    const syLang =
      typeof window !== "undefined"
        ? (window as unknown as { siyuan?: { config?: { lang?: string } } }).siyuan?.config?.lang
        : undefined;
    if (syLang === "zh_CN" || syLang === "zh_CHT") {
      this.settings.language = "zh";
    }
  }

  private async persistSettings(): Promise<void> {
    await this.saveData(STORAGE_FILE, this.settings);
  }

  private registerSlashCommands(): void {
    const dictateTitle = escapeHtml(this.t("slashDictateName", "Yap: Voice dictation (offline)"));
    const dictateDesc = escapeHtml(
      this.t("slashDictateDesc", "Record from microphone and insert text locally")
    );
    const audioTitle = escapeHtml(
      this.t("slashAudioName", "Yap: Transcribe audio file (offline)")
    );
    const audioDesc = escapeHtml(
      this.t("slashAudioDesc", "Pick an audio file and insert timestamped transcript")
    );

    this.protyleSlash = [
      {
        filter: ["yap", "dictate", "voice", "mic", "语音", "听写", "语音听写"],
        html: `<div class="b3-list-item__first yap-slash-item"><span class="b3-list-item__text">${dictateTitle}</span><span class="b3-list-item__meta yap-slash-meta">${dictateDesc}</span></div>`,
        id: "yap-siyuan-dictate",
        callback: (protyle: SiYuanProtyle) => {
          this.activeProtyle = protyle;
          void this.toggleDictation(protyle);
        },
      },
      {
        filter: ["yap-audio", "transcribe", "audio", "音频", "转录", "音频转录"],
        html: `<div class="b3-list-item__first yap-slash-item"><span class="b3-list-item__text">${audioTitle}</span><span class="b3-list-item__meta yap-slash-meta">${audioDesc}</span></div>`,
        id: "yap-siyuan-transcribe-audio",
        callback: (protyle: SiYuanProtyle) => {
          this.activeProtyle = protyle;
          this.pickAndTranscribeAudio(protyle);
        },
      },
    ];
  }

  private registerCommands(): void {
    this.addCommand({
      langKey: "cmdToggleDictation",
      langText: this.t("cmdToggleDictation", "Start or stop voice dictation"),
      hotkey: "⌥⇧Y",
      editorCallback: (protyle: SiYuanProtyle) => {
        this.activeProtyle = protyle;
        void this.toggleDictation(protyle);
      },
      callback: () => {
        void this.toggleDictation(null);
      },
    });

    this.addCommand({
      langKey: "cmdTranscribeAudio",
      langText: this.t("cmdTranscribeAudio", "Transcribe audio file (offline)"),
      hotkey: "",
      editorCallback: (protyle: SiYuanProtyle) => {
        this.activeProtyle = protyle;
        this.pickAndTranscribeAudio(protyle);
      },
      callback: () => {
        this.pickAndTranscribeAudio(null);
      },
    });

    this.addCommand({
      langKey: "cmdCancelDictation",
      langText: this.t("cmdCancelDictation", "Cancel active voice dictation"),
      hotkey: "",
      callback: () => {
        this.cancelDictation();
      },
    });

    this.addCommand({
      langKey: "cmdAddSelectedWord",
      langText: this.t("cmdAddSelectedWord", "Add selected text to custom words"),
      hotkey: "",
      callback: () => {
        void this.addSelectedTextToWords();
      },
    });

    this.addCommand({
      langKey: "cmdRefreshVocab",
      langText: this.t("cmdRefreshVocab", "Refresh workspace document vocabulary"),
      hotkey: "",
      callback: () => {
        void this.refreshWorkspaceVocabulary(true);
      },
    });
  }

  private openTopBarMenu(event: MouseEvent): void {
    const menu = new Menu("yap-siyuan-topbar-menu");
    menu.addItem({
      label: this.recording
        ? this.t("menuStopDictation", "Stop and insert dictation")
        : this.t("menuStartDictation", "Start voice dictation"),
      icon: ICON_ID,
      click: () => {
        void this.toggleDictation(null);
      },
    });
    if (this.recording) {
      menu.addItem({
        label: this.t("menuCancelDictation", "Cancel recording"),
        click: () => {
          this.cancelDictation();
        },
      });
    }
    menu.addItem({
      label: this.t("menuTranscribeAudio", "Transcribe audio file (offline)"),
      click: () => {
        this.pickAndTranscribeAudio(null);
      },
    });
    menu.addSeparator();
    menu.addItem({
      label: this.t("menuRefreshVocab", "Refresh workspace vocabulary"),
      click: () => {
        void this.refreshWorkspaceVocabulary(true);
      },
    });
    menu.addItem({
      label: this.t("menuSettings", "Yap settings"),
      click: () => {
        this.openSetting();
      },
    });
    if (!this.isPro() || isFreeTrial(this.settings.account)) {
      menu.addItem({
        label: this.t("menuUpgradePro", "Upgrade to Yap Pro"),
        click: () => {
          void getPlansUrl(this.settings.account, YAP_LINKS.proPage, undefined, "siyuan").then((url) => {
            window.open(url, "_blank", "noopener,noreferrer");
          });
        },
      });
    }

    const rect = this.topBarEl?.getBoundingClientRect();
    menu.open({
      x: event.clientX || (rect ? rect.right : 200),
      y: event.clientY || (rect ? rect.bottom + 6 : 48),
      isLeft: true,
    });
  }

  private handleProgress(progress: SpeechProgress): void {
    let message = "";
    const tierSpec = SPEECH_MODELS[this.settings.modelTier] ?? SPEECH_MODELS.base;
    const approxMb =
      this.settings.language === "en" ? tierSpec.english.approxMb : tierSpec.multilingual.approxMb;

    if (progress.stage === "wasm") {
      message = this.t(
        "msgLoadingWasm",
        "Yap: Downloading SHA-256-verified local speech runtime (14 MB, once)..."
      );
    } else if (progress.stage === "model" && !progress.loadedBytes) {
      message = this.t("msgLoadingModel", "Yap: Downloading local Whisper model ({mb} MB, once)...", {
        mb: approxMb,
      });
    } else if (progress.stage === "warming") {
      message = this.t("msgWarming", "Yap: Preparing on-device Whisper model...");
    } else if (progress.stage === "transcribing" && progress.chunkCount && progress.chunkCount > 1) {
      message = this.t(
        "msgTranscribingChunk",
        "Yap: Transcribing audio chunk {current} of {total}...",
        { current: progress.chunkIndex ?? 1, total: progress.chunkCount }
      );
    }

    if (message && message !== this.lastProgressNotice) {
      this.lastProgressNotice = message;
      showMessage(message, 4000, "info");
    }
  }

  private async toggleDictation(protyle: SiYuanProtyle | null): Promise<void> {
    if (protyle) this.activeProtyle = protyle;
    if (this.recording) {
      await this.finishDictation();
      return;
    }
    if (this.busy) {
      showMessage(
        this.t("msgAudioBusy", "Yap: Finish the current dictation or transcription first."),
        3000,
        "info"
      );
      return;
    }
    try {
      this.recording = await startMicRecording();
      this.updateTopBarState("recording");
      showMessage(
        this.t(
          "msgListening",
          "Yap: Listening locally... click the mic or press the shortcut again to insert."
        ),
        5000,
        "info"
      );
    } catch (err) {
      this.recording = null;
      this.updateTopBarState("idle");
      showMessage(
        this.t("msgErrorPrefix", "Yap: {error}", {
          error: err instanceof Error ? err.message : String(err),
        }),
        5000,
        "error"
      );
    }
  }

  private cancelDictation(): void {
    if (!this.recording) return;
    this.recording.cancel();
    this.recording = null;
    this.updateTopBarState("idle");
    showMessage(this.t("msgCancelled", "Yap: Dictation cancelled."), 2500, "info");
  }

  private async finishDictation(): Promise<void> {
    const session = this.recording;
    if (!session) return;
    this.recording = null;
    this.busy = true;
    this.lastProgressNotice = "";
    this.updateTopBarState("working");

    try {
      const pcm = await session.stop();
      if (!pcm.length) {
        showMessage(this.t("msgNoSpeech", "Yap: No speech heard."), 2500, "info");
        return;
      }
      showMessage(this.t("msgTranscribing", "Yap: Transcribing locally..."), 3000, "info");
      const res = await this.engine.transcribe(
        pcm,
        this.settings.language,
        this.settings.modelTier,
        (p) => this.handleProgress(p)
      );
      const finalText = this.applyTextPipeline(res.text, res.language || this.settings.language);
      if (!finalText) {
        showMessage(this.t("msgNoSpeech", "Yap: No speech heard."), 2500, "info");
        return;
      }
      const inserted = await this.insertText(finalText, false);
      showMessage(
        inserted
          ? this.t("msgInserted", "Yap: Inserted dictated text.")
          : this.t(
              "msgCopiedFallback",
              "Yap: No active editor cursor found. Transcript copied to clipboard."
            ),
        3500,
        "info"
      );
    } catch (err) {
      showMessage(
        this.t("msgErrorPrefix", "Yap: {error}", {
          error: err instanceof Error ? err.message : String(err),
        }),
        6000,
        "error"
      );
    } finally {
      this.busy = false;
      this.updateTopBarState("idle");
    }
  }

  private pickAndTranscribeAudio(protyle: SiYuanProtyle | null): void {
    if (protyle) this.activeProtyle = protyle;
    if (this.busy || this.recording) {
      showMessage(
        this.t("msgAudioBusy", "Yap: Finish the current dictation or transcription first."),
        3000,
        "info"
      );
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = AUDIO_ACCEPT;
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void this.transcribeAudioFile(file);
    };
    input.click();
  }

  private async transcribeAudioFile(file: File): Promise<void> {
    this.busy = true;
    this.lastProgressNotice = "";
    this.updateTopBarState("working");
    try {
      const bytes = await file.arrayBuffer();
      const pcm = await decodeAudioToMono16k(bytes);
      const limits = this.activeLimits();
      const { segments, language, truncated } = await this.engine.transcribeInSegments(
        pcm,
        this.settings.language,
        this.settings.modelTier,
        limits.audioMinutes * 60,
        (p) => this.handleProgress(p)
      );
      const polished = segments
        .map((seg) => ({
          startSec: seg.startSec,
          text: this.applyTextPipeline(seg.text, language || this.settings.language),
        }))
        .filter((seg) => seg.text.length > 0);

      if (!polished.length) {
        showMessage(
          this.t("msgTranscriptEmpty", "Yap: No speech detected in {file}.", { file: file.name }),
          4000,
          "info"
        );
        return;
      }

      const md = formatTranscriptMarkdown(file.name, polished, {
        includeTimestamps: this.settings.includeTimestamps,
        truncatedAtMinutes: truncated ? limits.audioMinutes : null,
      });
      const inserted = await this.insertText(md, true);
      showMessage(
        inserted
          ? truncated
            ? this.t(
                "msgTranscriptTruncated",
                "Yap: Inserted first {minutes} minutes of {file} (free limit). Upgrade to Yap Pro in settings for up to 240 minutes.",
                { minutes: limits.audioMinutes, file: file.name }
              )
            : this.t("msgTranscriptInserted", "Yap: Inserted offline transcript for {file}.", {
                file: file.name,
              })
          : this.t(
              "msgCopiedFallback",
              "Yap: No active editor cursor found. Transcript copied to clipboard."
            ),
        truncated ? 6000 : 4500,
        "info"
      );
    } catch (err) {
      showMessage(
        this.t("msgErrorPrefix", "Yap: {error}", {
          error: err instanceof Error ? err.message : String(err),
        }),
        6000,
        "error"
      );
    } finally {
      this.busy = false;
      this.updateTopBarState("idle");
    }
  }

  private async insertText(text: string, isBlock: boolean): Promise<boolean> {
    if (this.activeProtyle && typeof this.activeProtyle.insert === "function") {
      try {
        this.activeProtyle.insert(text, isBlock);
        return true;
      } catch {
        // Fall through to active DOM / kernel API fallback.
      }
    }

    if (typeof document !== "undefined") {
      const active = document.activeElement as HTMLElement | null;
      if (active && active.isContentEditable && active.closest(".protyle-wysiwyg")) {
        try {
          if (document.execCommand("insertText", false, text)) {
            return true;
          }
        } catch {
          // Continue to kernel appendBlock fallback.
        }
      }

      const visibleRoot =
        this.activeProtyle?.block?.rootID ||
        document
          .querySelector(".protyle:not(.fn__none) .protyle-title[data-node-id]")
          ?.getAttribute("data-node-id") ||
        "";
      if (visibleRoot) {
        try {
          const res = await fetch("/api/block/appendBlock", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              dataType: "markdown",
              data: text,
              parentID: visibleRoot,
            }),
          });
          if (res.ok) return true;
        } catch {
          // Fall through to clipboard fallback.
        }
      }
    }

    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
    } catch {
      // Ignore clipboard failure.
    }
    return false;
  }

  private async addSelectedTextToWords(): Promise<void> {
    const selected = typeof window !== "undefined" ? window.getSelection()?.toString().trim() ?? "" : "";
    if (!selected) {
      showMessage(
        this.t("msgSelectWordFirst", "Yap: Highlight a word or short phrase first."),
        3000,
        "info"
      );
      return;
    }
    const limits = this.activeLimits();
    if (this.settings.customWords.length >= limits.words) {
      showMessage(
        this.t(
          "msgWordLimit",
          "Yap: Free limit reached ({limit} custom words). Sign in with Yap Pro for up to 1,000.",
          { limit: limits.words }
        ),
        5000,
        "info"
      );
      return;
    }
    const next = addWord(this.settings.customWords, selected);
    if (!next) {
      showMessage(
        this.t("msgSelectWordFirst", "Yap: Highlight a word or short phrase first."),
        3000,
        "info"
      );
      return;
    }
    this.settings.customWords = next;
    await this.persistSettings();
    this.initSettings();
    showMessage(
      this.t("msgWordAdded", 'Yap: Added "{word}" to custom words.', { word: selected }),
      3000,
      "info"
    );
  }

  private async refreshWorkspaceVocabulary(notify: boolean): Promise<void> {
    try {
      const res = await fetch("/api/query/sql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stmt: "SELECT DISTINCT content FROM blocks WHERE type = 'd' AND content != '' LIMIT 2000",
        }),
      });
      if (!res.ok) return;
      const body = (await res.json()) as { data?: Array<{ content?: string }> };
      const titles = Array.isArray(body?.data)
        ? body.data.map((row) => String(row?.content ?? "")).filter(Boolean)
        : [];
      this.workspaceWords = extractWorkspaceWords(titles, PRO_LIMITS.workspaceWords);
      if (notify) {
        const activeCount = Math.min(this.workspaceWords.length, this.activeLimits().workspaceWords);
        showMessage(
          this.t("msgVocabRefreshed", "Yap: Loaded {count} workspace document titles for spelling.", {
            count: activeCount,
          }),
          3500,
          "info"
        );
      }
    } catch {
      // Ignore if running outside SiYuan kernel API.
    }
  }

  private initSettings(): void {
    if (typeof Setting !== "function") return;
    const limits = this.activeLimits();

    const langSelect = document.createElement("select");
    langSelect.className = "b3-select fn__size200";
    for (const item of COMMON_LANGUAGES) {
      const opt = document.createElement("option");
      opt.value = item.code;
      opt.textContent = item.label;
      if (item.code === this.settings.language) opt.selected = true;
      langSelect.appendChild(opt);
    }

    const modelSelect = document.createElement("select");
    modelSelect.className = "b3-select fn__size200";
    for (const [val, key, fallback] of [
      ["base", "settingModelBase", "Base (~77 MB, recommended)"],
      ["tiny", "settingModelTiny", "Tiny (~41 MB, faster download)"],
    ] as const) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = this.t(key, fallback);
      if (val === this.settings.modelTier) opt.selected = true;
      modelSelect.appendChild(opt);
    }

    const makeCheckbox = (checked: boolean, labelText: string) => {
      const wrap = document.createElement("label");
      wrap.className = "yap-setting-check";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.className = "b3-switch";
      box.checked = checked;
      const span = document.createElement("span");
      span.textContent = labelText;
      wrap.appendChild(box);
      wrap.appendChild(span);
      return { wrap, box };
    };

    const cleanStack = document.createElement("div");
    cleanStack.className = "yap-setting-stack";
    const fillersCheck = makeCheckbox(
      this.settings.removeFillers,
      this.t("settingRemoveFillers", "Remove English filler words (um, uh, erm)")
    );
    const punctCheck = makeCheckbox(
      this.settings.autoPunctuate,
      this.t("settingAutoPunctuate", "Auto-capitalize and punctuate sentences")
    );
    const spokenCheck = makeCheckbox(
      this.settings.spokenPunctuation,
      this.t("settingSpokenPunct", "Spoken punctuation commands (comma, period, new line)")
    );
    const tsCheck = makeCheckbox(
      this.settings.includeTimestamps,
      this.t("settingTimestamps", "Include [MM:SS] timestamps in audio file transcripts")
    );
    cleanStack.appendChild(fillersCheck.wrap);
    cleanStack.appendChild(punctCheck.wrap);
    cleanStack.appendChild(spokenCheck.wrap);
    cleanStack.appendChild(tsCheck.wrap);

    const vocabCheck = makeCheckbox(
      this.settings.useWorkspaceWords,
      this.t("settingUseVocab", "Read SiYuan document titles for spelling (local SQL only)")
    );

    const wordsArea = document.createElement("textarea");
    wordsArea.className = "b3-text-field yap-setting-textarea";
    wordsArea.placeholder = this.t(
      "settingWordsPlaceholder",
      "SiYuan = sea yuan, see one\nParakeet = para keet"
    );
    wordsArea.value = serializeCustomWordsLines(this.settings.customWords);

    const templatesArea = document.createElement("textarea");
    templatesArea.className = "b3-text-field yap-setting-textarea";
    templatesArea.placeholder = this.t(
      "settingTemplatesPlaceholder",
      "meeting template => ## Notes\\n- Attendees:\\n- Action items:"
    );
    templatesArea.value = serializeTemplatesLines(this.settings.savedTexts);

    const accountStack = document.createElement("div");
    accountStack.className = "yap-setting-stack";
    this.renderAccountControls(accountStack);

    this.setting = new Setting({
      width: "680px",
      height: "620px",
      confirmCallback: () => {
        this.settings.language = langSelect.value || "auto";
        this.settings.modelTier = (modelSelect.value === "tiny" ? "tiny" : "base") as ModelTier;
        this.settings.removeFillers = fillersCheck.box.checked;
        this.settings.autoPunctuate = punctCheck.box.checked;
        this.settings.spokenPunctuation = spokenCheck.box.checked;
        this.settings.includeTimestamps = tsCheck.box.checked;
        this.settings.useWorkspaceWords = vocabCheck.box.checked;
        this.settings.customWords = parseCustomWordsLines(wordsArea.value);
        this.settings.savedTexts = parseTemplatesLines(templatesArea.value);
        void this.persistSettings().then(() => {
          if (this.settings.useWorkspaceWords) void this.refreshWorkspaceVocabulary(false);
          this.initSettings();
        });
      },
    });

    this.setting.addItem({
      title: this.t("settingLangTitle", "Speech language"),
      description: this.t(
        "settingLangDesc",
        "Choose English for fastest English accuracy, Chinese, another language, or Auto-detect across 99 languages."
      ),
      createActionElement: () => langSelect,
    });

    this.setting.addItem({
      title: this.t("settingModelTitle", "Whisper model size"),
      description: this.t(
        "settingModelDesc",
        "Base (~77 MB) is more accurate; Tiny (~41 MB) is faster on older machines and mobile."
      ),
      createActionElement: () => modelSelect,
    });

    this.setting.addItem({
      title: this.t("settingCleanTitle", "Text cleanup"),
      description: this.t(
        "settingCleanDesc",
        "Automatically clean filler words, capitalize sentences, and apply spoken punctuation."
      ),
      direction: "column",
      createActionElement: () => cleanStack,
    });

    this.setting.addItem({
      title: this.t("settingVocabTitle", "Workspace vocabulary"),
      description: this.t(
        "settingVocabDesc",
        "Use your SiYuan document titles locally to spell people, projects, and domain terms accurately ({limit} active).",
        { limit: limits.workspaceWords }
      ),
      direction: "column",
      createActionElement: () => vocabCheck.wrap,
    });

    this.setting.addItem({
      title: this.t("settingWordsTitle", "Custom words ({count}/{limit})", {
        count: this.settings.customWords.length,
        limit: limits.words,
      }),
      description: this.t(
        "settingWordsDesc",
        "One entry per line. Format: Word  or  Word = misheard1, misheard2"
      ),
      direction: "column",
      createActionElement: () => wordsArea,
    });

    this.setting.addItem({
      title: this.t("settingTemplatesTitle", "Voice templates ({count}/{limit})", {
        count: this.settings.savedTexts.length,
        limit: limits.savedTexts,
      }),
      description: this.t(
        "settingTemplatesDesc",
        "Expand a spoken trigger phrase into a longer Markdown block. Format: trigger phrase => expanded text"
      ),
      direction: "column",
      createActionElement: () => templatesArea,
    });

    this.setting.addItem({
      title: this.t("settingAccountTitle", "Yap Pro (optional)"),
      description: this.t(
        "settingAccountDesc",
        "Free includes unlimited live dictation, 10-minute audio files, 5 custom words, 10 workspace titles, and 3 templates. Yap Pro unlocks 1,000 custom words, 1,000 workspace titles, 500 templates, 240-minute audio files, and Yap native desktop/mobile apps."
      ),
      direction: "column",
      createActionElement: () => accountStack,
    });
  }

  private renderAccountControls(container: HTMLElement): void {
    while (container.firstChild) container.removeChild(container.firstChild);

    if (this.settings.account) {
      const badge = document.createElement("div");
      badge.className = "yap-account-badge";
      const freeTrial = isFreeTrial(this.settings.account);
      const statusText = freeTrial
        ? this.t("accountFreeTrial", "7-day free trial active")
        : this.isPro()
          ? this.t("accountActivePro", "Yap Pro active")
          : this.t("accountNoPro", "Free account (no active Pro plan)");
      badge.textContent = this.t("accountSignedIn", "Signed in as {email} ({status})", {
        email: this.settings.account.email,
        status: statusText,
      });
      container.appendChild(badge);

      const row = document.createElement("div");
      row.className = "yap-setting-row";

      const refreshBtn = document.createElement("button");
      refreshBtn.type = "button";
      refreshBtn.className = "b3-button b3-button--outline";
      refreshBtn.textContent = this.t("accountRefresh", "Refresh licence");
      refreshBtn.onclick = async () => {
        refreshBtn.disabled = true;
        const next = await refreshAccount(this.settings.account);
        this.settings.account = next;
        await this.persistSettings();
        this.renderAccountControls(container);
      };

      const upgradeBtn = document.createElement("button");
      upgradeBtn.type = "button";
      upgradeBtn.className = !this.isPro() || freeTrial ? "b3-button" : "b3-button b3-button--outline";
      upgradeBtn.textContent = this.t("accountUpgrade", "Get Yap Pro / Desktop app");
      upgradeBtn.onclick = async () => {
        const url = await getPlansUrl(this.settings.account, YAP_LINKS.proPage, undefined, "siyuan");
        window.open(url, "_blank", "noopener,noreferrer");
      };

      const signOutBtn = document.createElement("button");
      signOutBtn.type = "button";
      signOutBtn.className = "b3-button b3-button--cancel";
      signOutBtn.textContent = this.t("accountSignOut", "Sign out");
      signOutBtn.onclick = async () => {
        this.settings.account = null;
        await this.persistSettings();
        this.renderAccountControls(container);
      };

      row.appendChild(upgradeBtn);
      row.appendChild(refreshBtn);
      row.appendChild(signOutBtn);
      container.appendChild(row);
      return;
    }

    const row1 = document.createElement("div");
    row1.className = "yap-setting-row";
    const emailInput = document.createElement("input");
    emailInput.type = "email";
    emailInput.className = "b3-text-field fn__size200";
    emailInput.placeholder = this.t("accountEmailPlaceholder", "you@example.com");

    const sendBtn = document.createElement("button");
    sendBtn.type = "button";
    sendBtn.className = "b3-button b3-button--outline";
    sendBtn.textContent = this.t("accountSendCode", "Send sign-in code");

    const upgradeLink = document.createElement("button");
    upgradeLink.type = "button";
    upgradeLink.className = "b3-button";
    upgradeLink.textContent = this.t("accountUpgrade", "Get Yap Pro / Desktop app");
    upgradeLink.onclick = () => {
      window.open(YAP_LINKS.proPage, "_blank", "noopener,noreferrer");
    };

    row1.appendChild(emailInput);
    row1.appendChild(sendBtn);
    row1.appendChild(upgradeLink);
    container.appendChild(row1);

    const row2 = document.createElement("div");
    row2.className = "yap-setting-row";
    const codeInput = document.createElement("input");
    codeInput.type = "text";
    codeInput.className = "b3-text-field fn__size200";
    codeInput.placeholder = this.t("accountCodePlaceholder", "6-digit code");
    codeInput.maxLength = 12;

    const verifyBtn = document.createElement("button");
    verifyBtn.type = "button";
    verifyBtn.className = "b3-button b3-button--outline";
    verifyBtn.textContent = this.t("accountVerify", "Verify code");

    row2.appendChild(codeInput);
    row2.appendChild(verifyBtn);
    container.appendChild(row2);

    sendBtn.onclick = async () => {
      const email = emailInput.value.trim();
      if (!email) return;
      sendBtn.disabled = true;
      try {
        await sendSignInCode(email);
        showMessage(
          this.t("accountCodeSent", "Sign-in code sent to {email}. Check your inbox.", { email }),
          4500,
          "info"
        );
      } catch (err) {
        showMessage(
          this.t("msgErrorPrefix", "Yap: {error}", {
            error: err instanceof Error ? err.message : String(err),
          }),
          5000,
          "error"
        );
      } finally {
        sendBtn.disabled = false;
      }
    };

    verifyBtn.onclick = async () => {
      const email = emailInput.value.trim();
      const code = codeInput.value.trim();
      if (!email || !code) return;
      verifyBtn.disabled = true;
      try {
        const { account } = await verifySignInCode(email, code);
        this.settings.account = account;
        await this.persistSettings();
        showMessage(
          this.t("accountVerified", "Signed in as {email}.", { email: account.email }),
          4000,
          "info"
        );
        this.renderAccountControls(container);
      } catch (err) {
        showMessage(
          this.t("msgErrorPrefix", "Yap: {error}", {
            error: err instanceof Error ? err.message : String(err),
          }),
          5000,
          "error"
        );
      } finally {
        verifyBtn.disabled = false;
      }
    };
  }
}
