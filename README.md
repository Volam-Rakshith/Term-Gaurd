# TermGuard

A client-side terms of service and privacy policy analyzer. The UI, PDF/text parsing, clause highlighting, and fallback classifier run locally. The optional multilingual MiniLM model is fetched from Hugging Face on first use and cached by the browser; policy text is not sent to that model host or to a TermGuard backend.

## Project map

- `src/App.tsx` — responsive workbench, samples, scan lifecycle, filters, themes, and export controls.
- `src/workers/ai.worker.ts` — non-blocking multilingual embeddings, optional ONNX classifier, prototype/lexical fallback, summary selection, and translation.
- `src/components/` — risk gauge, share-card summary, synced document reader, and ML X-Ray drawer.
- `src/utils/pdfParser.ts` — local PDF.js, TXT, and Markdown extraction.
- `src/utils/platformBridge.ts` — browser/Tauri file, clipboard, save, download, and share fallbacks.
- `src-tauri/` — Tauri v2 desktop/mobile shell, plugins, CSP, and file permissions.
- `public/models/labels.json` — optional classifier label contract. A trained 384-d ONNX head is not included; add it as `public/models/termguard_classifier.onnx` to activate it.

## Web app and GitHub Pages

Requirements: Node.js 20.9 or newer and npm.

```sh
npm install
npm run dev
```

Create the static bundle with:

```sh
npm run build
npm run preview
```

Vite uses a relative asset base (`./`), so the `dist/` output works on a project subpath such as GitHub Pages. The included `.github/workflows/deploy.yml` publishes `dist/` when pushed to `main`; enable GitHub Pages with **GitHub Actions** as the source in repository settings.

## Windows installer (.exe)

Run these commands on Windows. Install the Tauri prerequisites first: Rust 1.90+ with the MSVC toolchain, Visual Studio Build Tools with the C++ desktop workload, and WebView2. The repository's `tauri:build` script targets the NSIS installer.

```powershell
npm install
npm run tauri:dev
npm run tauri:build
```

The NSIS setup executable is written under `src-tauri/target/release/bundle/nsis/`.

## Android APK

Install Rust 1.90+, JDK 17, Android Studio command-line tools, and Android SDK/NDK. Set the SDK environment variables (replace the NDK version with the one installed by Android Studio):

```sh
export JAVA_HOME="/path/to/jdk-17"
export ANDROID_HOME="$HOME/Android/Sdk"
export NDK_HOME="$ANDROID_HOME/ndk/<installed-version>"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
```

In Windows PowerShell, set the equivalents for the current terminal:

```powershell
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-17'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NDK_HOME = "$env:ANDROID_HOME\ndk\<installed-version>"
```

Add the Android Rust targets, then initialize the native project once:

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
npm install
npm run tauri:android:init
npm run tauri:android:dev
```

Build a release APK with:

```sh
npm run tauri:android
```

Tauri writes the APK below `src-tauri/gen/android/app/build/outputs/apk/`. Android signing configuration is required before publishing a production release to an app store.

## Optional classifier and translation models

The worker returns an immediate local phrase-scan snapshot while the optional multilingual model loads, then updates it with batched semantic inference. It screens common policy-template boilerplate and compares semantic matches against neutral legal-language examples to reduce false flags. It tries `Xenova/paraphrase-multilingual-MiniLM-L12-v2` with q8 quantization, WebGPU first and WASM second. If model loading is unavailable (offline, unsupported browser, or blocked host), it keeps the built-in multilingual phrase result. To provide a custom classifier, train it to accept the MiniLM 384-dimensional mean-pooled embedding and output logits matching `public/models/labels.json`; then place the file at `public/models/termguard_classifier.onnx`.

Summary translation first tries the browser's on-device `Translator` API. If absent, it can load `Xenova/nllb-200-distilled-600M` on demand. This is a large download and needs a compatible browser/runtime; if unavailable, the English summary remains visible with an explanatory notice.

## Important

This app is an informational screening aid, not legal advice. Inference quality depends on the source text, runtime, and optional model weights. Scanned PDFs need OCR before import. A static GitHub Pages deployment has no backend or hosting inference bill, but first-use model downloads still depend on the user's network and Hugging Face availability.
