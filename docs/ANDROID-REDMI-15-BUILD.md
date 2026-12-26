# Aether Deck — Xiaomi Redmi 15 4G (`arm64-v8a`) APK Setup Guide

This project is pre-configured strictly for **Xiaomi Redmi 15 4G** (Snapdragon 685, 64-bit `arm64-v8a` only, Android 15 / HyperOS 2.0) with embedded **Chaquopy Python 3.12** (`Pillow`, `fpdf2`, `openpyxl`, `qrcode`, `sqlite3`, `zipfile`).

## 1. Download Your Compiled APK via GitHub Actions

1. Sync this workspace to GitHub.
2. Open your GitHub repository → **Actions** tab → **Build Aether Deck APK (Redmi 15 4G · arm64-v8a)**.
3. Click **Run workflow** and paste your published Aether Deck HTTPS URL into `backend_url` (for example, your Cloud Run / AI Studio published URL) so `/api/*` inference and embeddings route cleanly from inside the APK.
4. When the workflow finishes (~4–6 minutes), download **`AetherDeck-Redmi15-4G-arm64-v8a-apk`** and sideload `AetherDeck-Redmi15-4G-arm64-v8a.apk` on your Redmi 15 4G.

## 2. Set Aether Deck as Default Digital Assistant (Xiaomi HyperOS 2.0)

1. Open **Settings → Apps → Manage apps → ⋮ (top right) → Other settings → Default apps → Assist & voice input**.
2. Tap **Default digital assistant app** → select **Aether Deck**.
3. Enable **Use text from screen** and **Use screenshot** so Aether's floating Baby Screen automatically receives screen context when invoked.

## 3. Map Hold-Power-Button to the Baby Screen

1. Open **Settings → Additional settings → Gesture shortcuts → Launch Digital Assistant**.
2. Enable **Press and hold the Power button for 0.5s**.
3. Now holding the Power button anywhere opens Aether's compact floating **Baby Screen** over your active app where you can:
   - Tap **Grab screen** to inspect the captured screenshot and screen text
   - Type or say `"start a 5 minute timer"` (launches Android Clock timer directly)
   - Tap **Bubble Level**, **OCR**, or **QR**
   - Run local Python 3.12 snippets with `/py ...`

## 4. Enable WhatsApp Notification Capture & Direct Reply

1. Open **Settings → Privacy protection → Special permissions → Notification access**.
2. Enable **Aether Universal Inbox**.
3. On HyperOS, also open **Settings → Apps → Manage apps → Aether Deck → Battery saver** and set to **No restrictions** (and enable **Autostart**) so the Notification Listener stays alive.

## 5. Gemini-Style App Shortcuts

Long-press the **Aether Deck** icon on your HyperOS home screen to invoke or pin direct shortcuts:
- **Quick Ask** (Baby Screen overlay)
- **Bubble Level**
- **OCR Reader**
- **QR Scanner**
