# Anime Stream — Vercel & GitHub Deployment Guide

This project is a Vite + React + TypeScript Single Page Application backed by Firebase Authentication and Cloud Firestore.

## Deploy to Vercel via GitHub

1. **Push to GitHub**
   Commit and push this repository to your GitHub account.

2. **Import into Vercel**
   - Go to [Vercel](https://vercel.com/new) and import your GitHub repository.
   - Vercel automatically detects the settings in `vercel.json`:
     - **Framework Preset:** `Vite`
     - **Build Command:** `npm run build`
     - **Output Directory:** `dist`
   - Click **Deploy**. SPA routing rewrites (`/watch/*`, `/party/*`, `/rebrand`, `/owner_dashboard`, etc.) and Google Sign-In popup headers are preconfigured in `vercel.json`.

3. **Authorize your Vercel Domain in Firebase Auth (Required for Google Sign-In)**
   - Open the [Firebase Console](https://console.firebase.google.com/) for your project (`zeostream-101be`).
   - Go to **Authentication → Settings → Authorized domains**.
   - Click **Add domain** and add `banricana.site` (and `www.banricana.site` if not redirected to the apex domain, plus your `.vercel.app` domain if still used).

4. **Optional Environment Variables**
   - Firebase defaults are loaded from `firebase-applet-config.json`.
   - If you ever point a Vercel deployment to a different Firebase project, set the `VITE_FIREBASE_*` keys listed in `.env.example` under **Vercel Project Settings → Environment Variables**.

## Local Development

```bash
npm install
npm run dev
```

## Production Build & Typecheck

```bash
npm run lint
npm run build
```
