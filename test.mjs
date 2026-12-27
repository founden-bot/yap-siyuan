#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const textMod = await import(path.join(here, ".test-text.mjs"));
const accountMod = await import(path.join(here, ".test-account.mjs"));

// 1. English & Chinese polish tests
assert.equal(textMod.polish("um hello world"), "Hello world.");
assert.equal(
  textMod.polish("hello comma world period new line second line", { applyCommands: true }),
  "Hello, world.\nSecond line."
);
assert.equal(
  textMod.polish("你好世界", { language: "zh" }),
  "你好世界。"
);
assert.equal(
  textMod.polish("这是一个测试。", { language: "zh" }),
  "这是一个测试。"
);
assert.equal(textMod.polish("[BLANK_AUDIO] (silence)"), "");

// 2. Custom words & workspace vocabulary tests
const custom = textMod.parseCustomWordsLines("SiYuan = sea yuan, see one\nParakeet = para keet");
assert.equal(custom.length, 2);
assert.equal(
  textMod.applyWords("I use sea yuan with para keet every day.", custom),
  "I use SiYuan with Parakeet every day."
);
assert.equal(textMod.serializeCustomWordsLines(custom), "SiYuan = sea yuan, see one\nParakeet = para keet");

const wsWords = textMod.extractWorkspaceWords([
  "2026-12-25",
  "index",
  "日记",
  "Q4 Product Architecture",
  "思源笔记语音工作流",
  "ParakeetV3",
]);
assert.deepEqual(
  wsWords.map((w) => w.word),
  ["Q4 Product Architecture", "思源笔记语音工作流", "ParakeetV3"]
);

// 3. Voice templates tests
const templates = textMod.parseTemplatesLines("meeting template => ## Notes\\n- Attendees:\\n- Actions:");
assert.equal(
  textMod.writeMine("meeting template.", { words: custom, texts: templates }),
  "## Notes\n- Attendees:\n- Actions:"
);

// 4. Transcript formatting tests
const md = textMod.formatTranscriptMarkdown(
  "interview.m4a",
  [
    { startSec: 0, text: "First point." },
    { startSec: 125, text: "Second point." },
  ],
  { includeTimestamps: true, truncatedAtMinutes: 10 }
);
assert.match(md, /## Transcript: interview\.m4a/);
assert.match(md, /\*\*\[00:00\]\*\* First point\./);
assert.match(md, /\*\*\[02:05\]\*\* Second point\./);
assert.match(md, /Stopped at 10 minutes/);
assert.ok(md.includes("https://yapapp.cc/siyuan?utm_source=siyuan&utm_medium=plugin&utm_campaign=siyuan-plugin&from=plugin#pro"));

// 5. Account lease tests
const leasePayload = Buffer.from(
  JSON.stringify({
    kind: "lease",
    allowed: true,
    expiresAt: Date.now() + 60_000,
    email: "user@example.com",
  })
)
  .toString("base64url");
const parsed = accountMod.readLease(`${leasePayload}.sig`);
assert.equal(parsed?.allowed, true);
assert.equal(accountMod.hasActivePro({ token: "a".repeat(64), email: "user@example.com", lease: parsed, checkAgainAt: 0 }), true);
// The site signs how long Pro works without a connection: a year for a plan paid once
const forGood = { token: "a".repeat(64), email: "user@example.com", checkAgainAt: 0, lease: { kind: "lease", allowed: true, state: "pro", issuedAt: Date.now(), expiresAt: Date.now() + 864e5, until: Date.now() + 864e5, offlineUntil: Date.now() + 365 * 864e5 } };
assert.equal(accountMod.hasActivePro(forGood, Date.now() + 60 * 864e5), true);
assert.equal(accountMod.hasActivePro(forGood, Date.now() + 366 * 864e5), false);
assert.equal(accountMod.isFreeTrial({ token: "a".repeat(64), email: "user@example.com", lease: { ...parsed, state: "free" }, checkAgainAt: 0 }), true);
assert.equal(accountMod.isFreeTrial({ token: "a".repeat(64), email: "user@example.com", lease: { ...parsed, state: "active" }, checkAgainAt: 0 }), false);
const linkCalls = [];
const signedInUrl = await accountMod.getPlansUrl(
  { token: "a".repeat(64), email: "user@example.com", lease: parsed, checkAgainAt: 0 },
  "https://yapapp.cc/siyuan#pro",
  async (url, body) => {
    linkCalls.push({ url, body });
    return { status: 200, json: { url: "https://yapapp.cc/api/account/session?token=ok" } };
  },
  "siyuan"
);
assert.equal(signedInUrl, "https://yapapp.cc/api/account/session?token=ok");
assert.deepEqual(linkCalls[0].body, { action: "plugin_pro", plugin: "siyuan" });

// 6. Verify plugin.json and i18n JSON validity
const manifest = JSON.parse(fs.readFileSync(path.join(here, "plugin.json"), "utf8"));
assert.equal(manifest.name, "yap-siyuan");
assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
assert.equal(manifest.icon, "icon.png");
assert.equal(manifest.preview, "preview.png");
const en = JSON.parse(fs.readFileSync(path.join(here, "i18n/en_US.json"), "utf8"));
const zh = JSON.parse(fs.readFileSync(path.join(here, "i18n/zh_CN.json"), "utf8"));
assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort(), "en_US and zh_CN keys must match exactly");

// 7. Runtime CommonJS smoke test against a mock `siyuan` module
const origLoad = Module._load;
const registered = { icons: [], topBars: [], commands: [], messages: [], settingItems: 0 };

class MockPlugin {
  constructor() {
    this.i18n = en;
    this.protyleSlash = [];
  }
  addIcons(svg) {
    registered.icons.push(svg);
  }
  addTopBar(opts) {
    registered.topBars.push(opts);
    return {
      classList: { toggle() {} },
      setAttribute() {},
      addEventListener() {},
      getBoundingClientRect: () => ({ right: 100, bottom: 40 }),
    };
  }
  addCommand(cmd) {
    registered.commands.push(cmd);
  }
  async loadData() {
    return null;
  }
  async saveData() {}
  openSetting() {}
}

class MockSetting {
  constructor() {}
  addItem() {
    registered.settingItems += 1;
  }
  open() {}
}

class MockMenu {
  addItem() {}
  addSeparator() {}
  open() {}
}

globalThis.document = {
  createElement: () => ({
    className: "",
    style: {},
    children: [],
    appendChild() {},
    removeChild() {},
    setAttribute() {},
  }),
};
globalThis.window = {
  clearTimeout,
  setTimeout,
  open() {},
};

Module._load = function (request, parent, isMain) {
  if (request === "siyuan") {
    return {
      Plugin: MockPlugin,
      Setting: MockSetting,
      Menu: MockMenu,
      showMessage: (msg) => registered.messages.push(msg),
    };
  }
  return origLoad.apply(this, arguments);
};

try {
  const require = Module.createRequire(import.meta.url);
  const loaded = require(path.join(here, "index.js"));
  const PluginCtor = loaded.default || loaded;
  assert.equal(typeof PluginCtor, "function", "index.js must export default Plugin class");
  const instance = new PluginCtor();
  await instance.onload();
  assert.equal(registered.icons.length, 1);
  assert.equal(registered.topBars.length, 1);
  assert.equal(registered.commands.length, 5);
  assert.equal(instance.protyleSlash.length, 2);
  assert.equal(registered.settingItems, 7);
  instance.onunload();
} finally {
  Module._load = origLoad;
}

console.log("All yap-siyuan unit and runtime smoke tests passed.");
