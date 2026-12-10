# Sourcing ConnectHub — GitHub version

Your contact directory as a free website on **GitHub Pages**, with data in **Firebase** (Google's free Spark plan, no credit card).
Name cards are read **on your phone** (free reader) — no Claude, no API keys, no per-scan cost.

What you get: sign in with Google · contacts synced across phone and computer · card photos and attachments · scan (several cards per photo), Excel import, WhatsApp/WeChat/email share, special days, undo/redo, backups.

Not available here: the Smart (Claude AI) reader and "Save to Google Drive" — use **Download everything (.zip)** and save it to Drive from your phone instead.

---

## Step 1 — Export your data from the Claude version (2 min)
1. Open ConnectHub in Claude → **Backup / import** → **Export to move app (.zip)**.
2. Save the file (on iPhone: *Save to Files*). Keep it for Step 6.

## Step 2 — Create the GitHub repository (3 min)
1. Go to github.com → **+** (top right) → **New repository**.
2. Name: `connecthub` · choose **Public** (GitHub Pages is free for public repos; your contacts are *not* in the repo — they live in Firebase behind your Google sign-in).
3. Tick **Add a README file** → **Create repository**.
4. **Add file → Upload files** → drag in everything from this folder (`index.html`, `firebase-adapter.js`, `firebase-config.js`, `firestore.rules`, `manifest.webmanifest`, the three `.png` icons, `.nojekyll`, and the **tess** folder with its 4 files) → **Commit changes**.
   *Tip: uploading folders works best from a computer browser.*
5. **Settings → Pages** → Source: **Deploy from a branch** → Branch: `main` / `(root)` → **Save**.
   After ~1 minute your site is at `https://YOUR-GITHUB-NAME.github.io/connecthub/`.

## Step 3 — Create the Firebase project (5 min)
1. Go to **console.firebase.google.com** → **Create a project** → name `connecthub` → you can turn Google Analytics off → **Create**.
2. **Build → Authentication → Get started → Sign-in method → Google → Enable** → choose your support email → **Save**.
3. Still in Authentication → **Settings → Authorized domains → Add domain** → `YOUR-GITHUB-NAME.github.io`.
4. **Build → Firestore Database → Create database** → location `asia-southeast1 (Singapore)` → **Start in production mode** → **Create**.
5. Firestore → **Rules** tab → paste the contents of `firestore.rules`, replace `YOUR_EMAIL@gmail.com` with your Google email (add colleagues as `'a@x.com', 'b@y.com'`) → **Publish**.

*(Cloud Storage is not needed — photos are stored inside Firestore, so the free plan is enough.)*

## Step 4 — Connect the website to Firebase (2 min)
1. Firebase → ⚙️ **Project settings** → **Your apps** → click **</>** (Web) → nickname `connecthub` → **Register app**.
2. Copy the values shown in `firebaseConfig`.
3. On GitHub open `firebase-config.js` → ✏️ **Edit** → replace each `PASTE_...` with your values → **Commit changes**.

## Step 5 — Open and sign in
Open `https://YOUR-GITHUB-NAME.github.io/connecthub/` → **Sign in with Google** (use the email you put in the rules).

## Step 6 — Bring your contacts in
**Backup / import → Choose a backup or CSV file** → pick the `ConnectHub move ….zip` from Step 1.
It uploads every contact, card photo and attachment (keep the screen open; ~1–3 minutes).

## Step 7 — Put it on your iPhone home screen
Open the site in **Safari** → **Share → Add to Home Screen** → name **ConnectHub** → **Add**.

---

### Free-plan limits (more than enough for a few thousand contacts)
Firestore Spark: 1 GiB stored, 50,000 reads and 20,000 writes per day. A card photo is about 0.3 MB.

### Files in this folder
| File | What it is |
|---|---|
| `index.html` | The app (same as the Claude version) |
| `firebase-adapter.js` | Connects the app to Firebase: Google sign-in, database, photo storage, downloads |
| `firebase-config.js` | **Your** Firebase project values (Step 4) |
| `firestore.rules` | Who may read/write (Step 3.5) |
| `tess/` | Free on-phone card reader and its English/Chinese language data |
| `manifest.webmanifest`, `*.png` | Home-screen name and icon |

### Updating later
Edit `index.html` on GitHub (or upload a new one) → commit → the site updates in about a minute.
