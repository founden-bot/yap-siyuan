declare module "yap-vendor/transformers" {
  export interface PipelineProgressEvent {
    status?: string;
    file?: string;
    loaded?: number;
    progress?: number;
  }

  export interface AsrResult {
    text?: string;
  }

  export interface AsrPipeline {
    (audio: Float32Array, options?: Record<string, unknown>): Promise<AsrResult>;
    dispose: () => Promise<void>;
  }

  export const env: {
    allowLocalModels: boolean;
    useWasmCache: boolean;
    backends: {
      onnx: {
        wasm: {
          wasmPaths: string | { mjs: string; wasm: string };
          numThreads: number;
        };
      };
    };
  };

  export class LogitsProcessorList {}

  export function pipeline(
    task: "automatic-speech-recognition",
    model: string,
    options?: Record<string, unknown>
  ): Promise<AsrPipeline>;
}

declare module "yap-vendor/speech-language" {
  export function speechLanguage(code: string): string;
  export function detectSpeechLanguage(
    model: unknown,
    audio: Float32Array,
    unused: undefined,
    LogitsProcessorListCtor: unknown
  ): Promise<string>;
}

declare module "yap-vendor/generated-worker" {
  export const SPEECH_WORKER_SOURCE: string;
  export const ORT_MJS_SOURCE: string;
}

declare module "siyuan" {
  export interface SiYuanProtyle {
    insert?: (htmlOrText: string, isBlock?: boolean, isUseProtyleRange?: boolean) => void;
    block?: {
      id?: string;
      rootID?: string;
    };
  }

  export interface SiYuanProtyleSlash {
    filter: string[];
    html: string;
    id: string;
    callback: (protyle: SiYuanProtyle) => void;
  }

  export interface SiYuanCommand {
    langKey: string;
    langText?: string;
    hotkey: string;
    callback?: () => void;
    editorCallback?: (protyle: SiYuanProtyle) => void;
  }

  export interface SiYuanTopBarOptions {
    icon: string;
    title: string;
    position?: "right" | "left";
    callback: (event: MouseEvent) => void;
  }

  export class Setting {
    constructor(options?: {
      width?: string;
      height?: string;
      confirmCallback?: () => void;
      destroyCallback?: () => void;
    });
    addItem(options: {
      title: string;
      description?: string;
      direction?: "row" | "column";
      createActionElement: () => HTMLElement;
    }): void;
    open(name: string): void;
  }

  export class Menu {
    constructor(id?: string);
    addItem(options: {
      label: string;
      icon?: string;
      click?: () => void;
    }): void;
    addSeparator(): void;
    open(options: { x: number; y: number; isLeft?: boolean }): void;
  }

  export function showMessage(text: string, timeout?: number, type?: "info" | "error"): void;

  export class Plugin {
    i18n: Record<string, string>;
    displayName: string;
    name: string;
    setting?: Setting;
    protyleSlash: SiYuanProtyleSlash[];
    constructor(options?: Record<string, unknown>);
    onload(): void | Promise<void>;
    onunload(): void;
    addIcons(svg: string): void;
    addTopBar(options: SiYuanTopBarOptions): HTMLElement;
    addCommand(options: SiYuanCommand): void;
    loadData(storageName: string): Promise<unknown>;
    saveData(storageName: string, content: unknown): Promise<void>;
    openSetting(): void;
  }
}
