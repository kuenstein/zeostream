# Zeostream Android APK Builder

This directory contains a lightweight Android WebView wrapper project that compiles into a standalone `.apk` you can host directly on your website (`public/downloads/zeostream.apk` or via `VITE_ANDROID_APK_URL`) without needing a Google Play Store account.

## Option 1: One-Click Build via GitHub Actions (Recommended, Free)

1. Push this repository to GitHub.
2. Go to **Actions → Build Android APK** in your GitHub repository.
3. Click **Run workflow** (optionally customize `app_url` if you use a custom domain other than `https://www.banricana.site`).
4. When the workflow finishes (~2–3 minutes), download `zeostream.apk` from the **Releases** tab (`android-latest`) or Workflow Artifacts.
5. To activate the **Download Zeostream.apk** button inside your web app (`/download`):
   - **Direct static hosting**: Place the downloaded file at `public/downloads/zeostream.apk` and deploy to Vercel, **OR**
   - **GitHub Release CDN**: Set `VITE_ANDROID_APK_URL` in Vercel Environment Variables to `https://github.com/<your-username>/<your-repo>/releases/download/android-latest/zeostream.apk` and redeploy.

## Option 2: Build Locally in Android Studio

1. Open the `android-apk/` folder in Android Studio.
2. Let Gradle sync, then choose **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or **Generate Signed Bundle / APK**).
3. Copy the resulting `.apk` to `public/downloads/zeostream.apk`.
