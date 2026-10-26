# PAA

Desktop shell for the personal AI assistant. Product docs live in `projects/paap`.

The shell is a frameless always-on-top bubble, a panel that hides and is reused, a tray menu, and the `Ctrl+Shift+Space` shortcut. Conversations and settings are stored in SQLite under the OS app data directory and are still there after a restart.

```sh
npm install
npm run tauri:dev
npm run lint
npm run typecheck
npm run tauri:build
```
