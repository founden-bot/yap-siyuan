# Yap Voice Dictation for SiYuan

> **2027 Offline Mac & Windows Dictation Resources:** [Download Yap (3 free days, no card)](https://yapapp.cc/download) · [Migrate Custom Words from Wispr Flow / Superwhisper / Dragon (/switch)](https://yapapp.cc/switch) · [2027 Switcher & 3-Year Cost Guide](https://founden-bot.github.io/dictation-switcher/) · [Writers & Journalists Offline Guide (Read the Docs)](https://offline-dictation-privacy-guide.readthedocs.io/en/latest/writers-journalists/) · [Team Lifetime Bundles](https://yapapp.cc/teams/lifetime)

Offline voice dictation and local audio file transcription inside [SiYuan](https://b3log.org/siyuan/), powered by on-device Whisper WebAssembly. No OpenAI API key, no cloud transcription servers, and no audio ever leaves your computer.

## Features

- **Live offline voice dictation**: Click the microphone icon in the top bar, type `/yap` (or `/语音听写`) in any block, or press `Alt+Shift+Y` to speak directly into your SiYuan document.
- **Offline audio file transcription**: Run `/yap-audio` (or right-click the top-bar microphone) to pick any `.m4a`, `.mp3`, `.wav`, `.ogg`, `.webm`, `.flac`, `.aac`, or `.mp4` recording and insert a clean Markdown transcript with `[MM:SS]` timestamps.
- **99 languages including English and Chinese**: Choose English (`whisper-base.en`), Chinese (`zh`), any of 25 common languages, or automatic 99-language detection.
- **Local workspace vocabulary**: Reads your SiYuan document titles locally through SiYuan's localhost SQL API so people, projects, and technical terms are spelled accurately when dictated.
- **Custom words and voice templates**: Add personal spelling rules (`SiYuan = sea yuan, see one`) or highlight any word and run `Add selected text to custom words`. Define spoken phrases that expand into Markdown blocks.
- **Works across desktop, web, and mobile**: Pure standard web APIs (`WebAssembly`, `Web Worker`, `MediaRecorder`, `AudioContext`) with zero Node.js filesystem dependencies (`backends: ["all"]`, `frontends: ["all"]`).

## Privacy and first-run download

- **Zero network requests on load**: Installing or enabling the plugin does not contact any external server.
- **One-time local model download**: The first time you dictate or transcribe, Yap downloads the SHA-256-verified ONNX WebAssembly runtime (~14 MB) and pinned Whisper weights (~77 MB Base or ~41 MB Tiny) into local browser cache. After that, dictation and transcription run offline.
- **Audio stays on your device**: Microphone audio, local audio files, transcripts, document titles, and custom words never leave your machine.
- **Optional Yap Pro sign-in**: Only if you choose to sign in with a [Yap Pro](https://yapapp.cc/siyuan) account does the plugin verify your licence status with `yapapp.cc` using a random device token.

## Free vs Yap Pro

| Feature | Free (no account) | Yap Pro |
| --- | --- | --- |
| Live on-device voice dictation | Unlimited | Unlimited |
| Local audio file transcription | Up to 10 minutes per file | Up to 240 minutes per file |
| Custom words | Up to 5 | Up to 1,000 |
| Workspace document titles | Up to 10 | Up to 1,000 |
| Saved voice templates | Up to 3 | Up to 500 |
| Native desktop and mobile apps | Separate trial | Included (macOS, Windows, iOS, Android) |

Learn more or get Yap Pro at [yapapp.cc/siyuan#pro](https://yapapp.cc/siyuan#pro).

## Building from source

```bash
node build.mjs
node test.mjs
```

## Offline Workflows & Team Lifetime Licences

- **Voice-to-Prompt Workflow Library & Words packs (CC BY 4.0):** [yapapp.cc/workflows](https://yapapp.cc/workflows?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan&utm_content=workflows) and [founden-bot/offline-voice-coding-kit](https://github.com/founden-bot/offline-voice-coding-kit)
- **Multi-Seat Team Lifetime Bundles (pay once, zero renewals):** 3 ($267), 5 ($395), or 10 ($690) transferable lifetime Yap Pro seats on Stripe at [yapapp.cc/teams/lifetime](https://yapapp.cc/teams/lifetime?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan&utm_content=teams) ([IT & privacy procurement kits](https://yapapp.cc/procurement?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan&utm_content=procurement)).

## Try Offline Now or Own Yap Pro Lifetime (No Subscription Required)

Built for SiYuan local-first note-takers who want speech recognition that never leaves their device:

- **Try local audio-to-text in your browser (zero install, zero upload):** [yapapp.cc/audio-to-text](https://yapapp.cc/audio-to-text?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan&utm_content=demo)
- **3-Year Offline vs Cloud Cost Calculator & Playbooks:** [Savings Calculator](https://yapapp.cc/calculator?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan&utm_content=calculator) · [Hands-Free & Privacy Playbooks](https://yapapp.cc/playbooks/rsi-accessibility-hands-free-dictation?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan&utm_content=playbook)
- **Zero-Login Stripe Checkout:** [Own Yap Pro Lifetime ($99 launch through Jan 7, regular $129 once)](https://yapapp.cc/pricing?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan&utm_content=lifetime#prepaid) or [Team Lifetime Packs (3/5/10 seats with VAT/EIN invoice)](https://yapapp.cc/teams/lifetime?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan&utm_content=teams#order)

## Real Product Walkthrough Demos (Apple Silicon Mac)

- **[Watch Demo 1 (57s MP4): Offline Voice Coding, Live Local Browser Transcription & 3-Year Savings Calculator](https://youtu.be/LyuFIJhJ3Yo) ([MP4 download](https://github.com/founden-bot/offline-voice-coding-kit/releases/download/v1.2.0/yap-offline-voice-coding-mac-demo.mp4))**
- **[Watch Demo 2 (60s MP4): Private Offline Dictation for Writers, Clinicians, HIPAA/GDPR Teams & Zero-Login Stripe Checkout](https://youtu.be/-yBC3hoR2hU) ([MP4 download](https://github.com/founden-bot/offline-voice-coding-kit/releases/download/v1.2.0/yap-private-mac-dictation-teams-demo.mp4))**


## Yap Pro & Switching from Cloud Dictation

- **Yap Pro (direct checkout, 10-day free trial):** [$49 first year ($6.90/month or $99 one-time Lifetime launch offer)](https://yapapp.cc/pricing?utm_source=siyuan&utm_medium=plugin&utm_campaign=yap-siyuan) unlocks extended Custom Words, 4-hour local audio transcription, and the native Mac, Windows, iPhone, and Android apps.
- **Switching from Wispr Flow, Superwhisper, MacWhisper, or Dragon?** [Convert your existing word list to `custom-words.json` in your browser](https://yapapp.cc/switch?utm_source=siyuan&utm_medium=plugin&utm_campaign=yap-siyuan) (100% client-side, zero upload).

## License

MIT License. Copyright (c) 2026 O-mega Enterprise, Inc. (Yap).

- **Self-hosted Nextcloud & LibreOffice Writer:** [Yap for Nextcloud (AGPL-3.0, browser-local Whisper, zero GPU server)](https://yapapp.cc/nextcloud?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan&utm_content=nextcloud) ([Deutsch](https://yapapp.cc/de/nextcloud)) and [Yap for LibreOffice Writer (.oxt, MIT)](https://yapapp.cc/libreoffice?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan&utm_content=libreoffice) ([Deutsch](https://yapapp.cc/de/libreoffice)).

## Official Storefronts & Browser Add-ons

- **Mac & Windows Desktop App + 2027 Custom Words Starter Kit (itch.io):** https://yapdictation.itch.io/yap-offline-dictation
- **Firefox Voice Typing Add-on (Free, 100% local):** https://addons.mozilla.org/en-US/firefox/addon/yap-voice-typing-dictation/
- **Firefox Audio to Text Add-on (Free, first 60 min/file local):** https://addons.mozilla.org/en-US/firefox/addon/audio-to-text-by-yap/
- **ONLYOFFICE Desktop & Docs Plugin (100% local):** https://founden-bot.github.io/yap-onlyoffice/
- **Yap Pro ($49 first year, $69/yr after, or $99 Lifetime):** https://yapapp.cc/pricing

## Back-to-Work 2027 & Offline Transcription

- **Back-to-Work 2027 Setup & Offers (Mac, Windows, iPhone, Android):** [yapapp.cc/back-to-work](https://yapapp.cc/back-to-work?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan) ($49 first year, $99 one-time Lifetime, or free 14-day trial with 2 minutes free before creating an account)
- **Free In-Browser Offline Audio Transcription (zero upload, speaker labels):** [yapapp.cc/offline-transcription](https://yapapp.cc/offline-transcription?utm_source=github&utm_medium=readme&utm_campaign=yap-siyuan)
