# PAA

Windows desktop app for a personal AI assistant. Product notes live in `projects/paap`.

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE). Third-party attributions are in [NOTICE](NOTICE).

The shell is a small always-on-top bubble, a panel that hides instead of closing, a tray menu, and the `Ctrl+Shift+Space` shortcut. Conversations and settings are stored in SQLite at `%APPDATA%\PAA\data\paa.sqlite`. Provider keys stay in the Windows credential store, one account per provider (`paa/provider:openai`, `openrouter`, `groq`, `gemini`, and `anthropic`). The database keeps only the last four characters of a key.

OpenAI, OpenRouter, and Groq use each host's chat-completions API. Gemini uses the native generate-content API. Claude uses the Anthropic Messages API. A new conversation copies the provider and model chosen in Settings. Changing the model inside a conversation affects the next message in that conversation only.

## Run

From `desktop/paa`:

```sh
npm install
npm run tauri:dev
```

If `cargo` is not on the path in Git Bash:

```sh
export PATH="$USERPROFILE/.cargo/bin:$PATH"
```

The dev window loads `http://localhost:1420`.

## Check

```sh
npm run lint
npm run typecheck
npm test
```



## Build

```sh
npm run tauri:build
```

The release build turns DevTools off and keeps the WebView on a `default-src 'self'` content security policy. Provider traffic is sent from Rust, not from the WebView. The installer is unsigned until a code-signing certificate is available.

Installers are written under `src-tauri/target/release/bundle/`.

Release measurement on this machine, after the WebView runtime was already installed: the installer binary showed the bubble in 314 ms and used 0 seconds of CPU over a 4 second idle sample. On that same release build, the first panel open took 95 ms and a later open took under 1 ms. The first launch immediately after compiling the release binary took about 14 seconds to show the bubble.