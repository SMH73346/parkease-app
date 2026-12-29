# SMH ParkEase (mobile app)

The ParkEase Android app, built with **Capacitor 9 + Vite**. Everything the app needs (pages, styles, fonts, QR code and map libraries) is inside the APK, so it opens and works with no internet. Only map pictures and routes come from OpenStreetMap online.

- Android 8.0 (API 26) or newer
- App ID: `com.smh.parkease`
- Web preview: the same build, published to GitHub Pages

## Folders

| Path | What it is |
|---|---|
| `index.html` | The app (screens, styles and logic). Split into modules in Phase 3. |
| `src/main.js` | Bundled fonts and compiled Tailwind CSS |
| `public/` | Files copied as they are: QR library, Leaflet map library, icons, web manifest, offline helper for the web preview |
| `android/` | The Android project (icons, splash, permissions, signing) |
| `.github/workflows/android.yml` | Builds the signed APK on every push to `main` |
| `.github/workflows/pages.yml` | Publishes the web preview to GitHub Pages |
| `keys/` | **Private.** Release signing key and the values for GitHub Secrets. Never commit it. |

## Build the APK on GitHub (no tools needed on your PC)

1. Push this folder to the `Parkease` repository (replacing the old files), including `.github/workflows/` but **not** `keys/`, `node_modules/` or `dist/`. The `.gitignore` already leaves those out.
2. Add the 4 secrets listed in `keys/README-SECRETS.txt`: repository → **Settings → Secrets and variables → Actions → New repository secret**.
3. For the web preview: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Open the **Actions** tab → **Android APK** → the latest run → download **SMH-ParkEase-APK**.

Every build has a higher version number and the same signature, so each new APK installs over the last one without losing data.

**First install only:** uninstall the old SMH ParkEase app first. It was signed with a different, temporary key, so Android won't let this one replace it.

## Run on your PC (optional)

Needs Node.js 24, plus JDK 21 and Android Studio if you want to build the APK locally.

```bash
npm install
npm run dev        # open the printed address in a browser
npm run android    # build and copy into android/, then open android/ in Android Studio
```

## Phase 1 checks

- [ ] Airplane mode on: the app opens on the login screen, looks right, and the demo accounts work.
- [ ] Open a booking's QR pass with airplane mode on: the QR code appears.
- [ ] Open the Map: the map library loads; map pictures appear only when back online.
- [ ] The QR scanner asks for the camera only when you open it; the map asks for location only when you tap Locate me.
- [ ] Install a second build over the first: it updates without uninstalling.
