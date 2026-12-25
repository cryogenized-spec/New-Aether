# Installing Aether Deck

Aether Deck ships an installable web app manifest, desktop/mobile icons and a production-only service worker. Build with the existing Bun lockfile (`bun install --frozen-lockfile`, `bun run build`) and run the existing Express server (`NODE_ENV=production bun run start`).

Open the app on localhost or on its trusted HTTPS origin. In Chrome or Edge select **Install Aether Deck** (or **Add to Home screen** on Android); on iOS Safari choose Share → Add to Home Screen.

The worker intentionally does not cache chat, files, provider credentials, API responses, or MCP relay sessions. If the server is unreachable it displays a simple offline message rather than a stale, potentially sensitive application page. The AI features need their configured backend.

**Hosting:** the existing backend expects provider credentials in server-side environment variables. Its API endpoints do not currently enforce user authentication. Do not expose a credential-bearing deployment to the public internet. Put the entire HTTPS origin (including `/api/*`) behind an authenticated access gateway or implement and test server-side authorization before making it remotely accessible. Never put keys in the manifest, client bundle, or repository.
