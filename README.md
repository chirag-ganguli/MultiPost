# MultiPost

Post one video, image or text to YouTube, Facebook, Instagram, Threads, TikTok, X, LinkedIn and Bluesky at once, and see all your analytics in one place. Runs on Windows and macOS. Your logins and data stay on your computer.

- [Is it free?](#is-it-free)
- [Install](#install)
- [Connect your accounts, step by step](#connect-your-accounts-step-by-step)
- [Make a post](#make-a-post)
- [Schedule, queue and retry](#schedule-queue-and-retry)
- [Content and analytics](#content-and-analytics)
- [Settings](#settings)
- [What each platform supports](#what-each-platform-supports)
- [Troubleshooting](#troubleshooting)
- [Privacy and security](#privacy-and-security)
- [Build from source](#build-from-source)
- [Releases](#releases-github-actions)
- [Project layout](#project-layout)

## Is it free?

MultiPost itself is free. There is no account, subscription or server. The only possible cost is what each platform charges for its developer API, because MultiPost talks to them directly using your own developer app.

| Platform | Cost to connect and post | Catch |
|---|---|---|
| YouTube | Free | Default quota is 100 uploads per day per Google project, plenty for personal use. |
| Facebook Pages | Free | Pages only, not personal profiles. |
| Instagram | Free | Business or Creator account linked to a Facebook Page. Reels (video) only. Up to 50 API posts per 24 hours. |
| Threads | Free | Media must come from a public URL you provide. |
| TikTok | Free | Until TikTok audits your app, posts arrive private. You can switch them to public in the TikTok app. |
| LinkedIn | Free | Personal profile posting is self-serve. No analytics available. |
| Bluesky | Free | None. |
| X (Twitter) | **Not free** | X has no free API tier. It is pay-per-use: buy credits, then about $0.015 per post, or $0.20 for a post that contains a link ([X pricing](https://docs.x.com/x-api/getting-started/pricing)). Skip X and everything else stays free. |

Prices and limits are set by the platforms and change. These were checked against their docs in late 2026.

## Install

1. Open the [Releases page](../../releases) of this repository and download the latest build.
   - **Windows:** `MultiPost-Setup-<version>-win-x64.exe`. Run it and follow the installer: choose a folder, and it adds a Start Menu entry, a Desktop shortcut and an uninstaller under Settings > Apps. If Windows SmartScreen warns about an unknown publisher, choose More info, then Run anyway.
   - **macOS:** `MultiPost-<version>-mac-arm64.dmg` for Apple Silicon (M1 and newer) or `-mac-x64.dmg` for Intel. Open it and drag MultiPost into Applications.
   - Do not run files from a `win-unpacked` folder. That is a raw build folder for developers, not an installed app.
2. macOS only: the app is not signed by Apple, so the first launch is blocked. Either right-click the app and choose Open, or run `xattr -cr /Applications/MultiPost.app` once in Terminal.

## Connect your accounts, step by step

How sign-in works: for each platform you create a free developer app once (about 10 minutes), paste its Client ID and secret into MultiPost, then log in through the platform's normal login page in your browser. MultiPost never sees your password. The Client ID and secret are stored encrypted on your computer.

Why your own app? This project is public and nothing secret can be shipped inside a public download, and platforms only let strangers log in through apps they have reviewed. Your own app, used only with your own accounts, needs no review.

**The same first steps for every platform (except Bluesky):**
1. In MultiPost, open **Accounts** and click **Connect** on the platform.
2. A window shows the steps for that platform and a **Redirect URI**, `http://127.0.0.1:53682/callback`. Copy it, you will paste it into the developer portal.
3. Follow the platform steps below, then paste the Client ID (and secret) back into MultiPost and click **Save and connect**.
4. Your browser opens the platform's login page. Approve access. The tab says "Connected to MultiPost", return to the app.

You can change the gear icon on a platform card later to replace credentials. To add more accounts of the same platform, click **Add another**.

### YouTube

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project.
2. **APIs & Services > Library**: search for **YouTube Data API v3** and click Enable.
3. **APIs & Services > OAuth consent screen**: choose **External**, enter an app name and your email, and add your own Google account under **Test users**.
4. On the same screen, click **Publish app** so the status is **In production**. If you skip this, Google signs you out every 7 days. You will see an "unverified app" warning when you log in. That is normal for personal use, choose Advanced, then continue.
5. **Credentials > Create credentials > OAuth client ID**, application type **Desktop app**.
6. Copy the **Client ID** and **Client secret** into MultiPost.

Notes: videos need a title. Vertical videos of 3 minutes or less get `#Shorts` added automatically (Settings can turn this off). Processing finishes on YouTube after the upload.

### Facebook Pages and Instagram

One Meta app and one login connects your Facebook Pages and the Instagram accounts linked to them.

Before you start: your Instagram account must be **Business or Creator** and linked to a Facebook Page you manage. Posting to personal Facebook profiles is not possible through any API.

1. Go to [Meta for Developers](https://developers.facebook.com/apps) and create an app. Choose the **Business** type (or "Other", then Business).
2. In the app, add the product **Facebook Login** (or Facebook Login for Business).
3. **Facebook Login > Settings**: paste `http://127.0.0.1:53682/callback` into **Valid OAuth Redirect URIs** and save.
4. **App settings > Basic**: copy the **App ID** and **App secret** into MultiPost.
5. Leave the app in **Development** mode. In this mode you, and anyone you add under App roles, can use all permissions with no App Review. That is all a personal tool needs.
6. In MultiPost, click **Connect** on Facebook Pages (or Instagram, it uses the same app). In the Facebook dialog, select your Pages and the linked Instagram accounts and approve.

Notes: Instagram supports **video (Reels)** only. Instagram does not accept local image files through the API, so image posts to Instagram are not supported. Facebook supports video, images (up to 10) and text.

### Threads

1. In the same Meta app (or a new one), add the use case **Access the Threads API**.
2. In the Threads API settings, add `http://127.0.0.1:53682/callback` as the redirect URI.
3. Under **App roles > Roles**, add your Threads account as a **Threads Tester** and accept the invite in Threads (Settings > Account > Website permissions > Invites).
4. Copy the **Threads App ID** and **Threads App Secret** (these are different from the Facebook ones) into MultiPost.

Notes: Threads accepts media only from a public web address. For text-only posts nothing extra is needed. For a post with media, turn on **Customize per platform**, open the Threads tab and paste the public URL of the file. If you do not have one, deselect Threads for that post.

### TikTok

1. Go to [TikTok for Developers](https://developers.tiktok.com/apps) and create an app.
2. Add the products **Login Kit** and **Content Posting API**. Enable **Direct Post**.
3. In Login Kit, add `http://127.0.0.1:53682/callback` as a redirect URI.
4. Copy the **Client key** and **Client secret** into MultiPost.

Notes: until TikTok audits your app, every post is forced to **private (Only me)**, and TikTok may not approve audits for apps that only post to your own account. After posting you can change the video to public in the TikTok app. If TikTok's portal refuses an `http://` redirect, TikTok sign-in will not work yet (see [Troubleshooting](#troubleshooting)). Videos only, up to 10 minutes.

### X (Twitter)

X charges for its API, so you pay for what you post.

1. Go to the [X Developer Portal](https://developer.x.com/en/portal/dashboard), sign in and **add credits** to your account (a few dollars covers hundreds of posts).
2. Create a **project** and an **app** inside it.
3. Open the app's **User authentication settings** and set it up: enable **OAuth 2.0**, type **Native App**, permissions **Read and write**, and paste `http://127.0.0.1:53682/callback` as the callback URL. Website URL can be any URL you own.
4. Open **Keys and tokens** and copy the **OAuth 2.0 Client ID** into MultiPost. A Client Secret is optional for the Native App type.

Notes: 280 characters, up to 4 images or one video (140 seconds). Posts containing a link cost more.

### LinkedIn

1. Go to [LinkedIn Developers](https://www.linkedin.com/developers/apps) and create an app. LinkedIn requires you to associate it with a **Company Page** (create a throwaway one if you do not have one) and verify it.
2. **Products** tab: request **Share on LinkedIn** and **Sign In with LinkedIn using OpenID Connect**. Both are self-serve.
3. **Auth** tab: add `http://127.0.0.1:53682/callback` under Authorized redirect URLs.
4. Copy the **Client ID** and **Primary Client Secret** into MultiPost.

Notes: posts go to your personal profile, with text, one image or one video. LinkedIn does not allow reading your post statistics through this free access, so LinkedIn shows no analytics. LinkedIn logins last 60 days, then click Reconnect.

### Bluesky

No developer app needed.

1. In Bluesky open **Settings > Privacy and security > App passwords** and create one.
2. In MultiPost click **Connect** on Bluesky, enter your handle (for example `you.bsky.social`) and the app password.

Notes: 300 characters, up to 4 images (each under 976 KB) or one video (up to 3 minutes, 100 MB). Hashtags and links are made clickable automatically.

## Make a post

1. **Add media.** Open **New post** and drag a video or images onto the drop area, or click it. MultiPost reads the length, size and shape and makes a preview. You can also write a text-only post for platforms that allow it.
2. **Pick accounts** under **Post to**. Use Select all for everything.
3. **Write your text.**
   - **Same for all** is the default: one title, caption, hashtag list, first comment and visibility for every account.
   - **Customize per platform** adds a tab for each selected account. Anything you leave empty on a tab falls back to the shared text, and **Reset to shared** undoes your changes for that account.
   - The counter shows the length against the strictest limit. A red tint in the preview shows what would be cut off.
   - **Hashtag sets** and **Templates** insert saved text. **Save as template** stores the current caption.
4. **Check the right column.** Each account shows Ready or what to fix (too long, video too long or too large, missing title, needs a video, and so on). The Post button is disabled until every account is ready.
5. **Post now** or **Schedule**, then click the big button (or press Ctrl or Cmd + Enter).
6. Watch per-platform progress. A failed platform does not stop the others. Use **Retry** on a failed account, **Cancel** to stop everything, or **Edit and repost** to change and send again.

Other options: **First comment** is posted right after publishing on Facebook, Instagram, X and Bluesky. **Visibility** (public, unlisted, private) applies to YouTube and TikTok. **Save draft** keeps your work for later under **Drafts**.

## Schedule, queue and retry

- Choose **Schedule** next to the Post button and pick a date and time. The chips with a lightning bolt suggest your best times based on the engagement of your past posts.
- **Queue** shows Upcoming posts, History and a Calendar. From a card you can reschedule, post now, cancel, retry failed accounts, duplicate or delete.
- Scheduled posts publish **only while MultiPost is running**. Closing the window keeps it running in the system tray (Settings can turn this off). Quit from the tray menu to stop it. A post that was due while the computer was off or the app was closed is sent as soon as you open the app again.
- Network errors retry automatically up to 3 times with growing delays. Other errors (for example a rejected video) fail immediately with the platform's message.

## Content and analytics

**Content** lists every post from your connected accounts with thumbnails and live numbers. Search by text, filter by platform, account or type, sort by newest, views, likes, comments or engagement, and switch between grid and list. Click a post to open it on the platform.

**Analytics** combines all accounts:
- Views, engagement, engagement rate, followers and posts, each compared with the previous period.
- A trend chart (views, engagement or post count), by-platform bars, and follower growth.
- A per-account table, your top posts, and a best-time-to-post heatmap.
- **Export CSV** for spreadsheets, and **Refresh** to pull fresh numbers. Opening these pages also refreshes data that is more than 15 minutes old.

How to read it: numbers are the current totals of posts published in the chosen period. Follower history starts on the day you connect and builds up from there. Some platforms do not expose every metric (for example Bluesky has no view counts, LinkedIn has no statistics).

## Updates

MultiPost checks this repository's latest GitHub Release at startup and every few hours, and you can check any time under **Settings > About and updates**. It only talks to GitHub. Turn the automatic check off in the same place.

When a newer version exists, an **Update available** card appears at the bottom of the sidebar, with the release notes under Settings.

- **Windows:** click **Update**. The installer downloads in the background, then **Restart and update** closes the app, installs silently and reopens it. If a post is still publishing, the restart waits until it finishes. Your accounts, drafts and queue are kept.
- **macOS:** click **Download**. The new `.dmg` is saved to your Downloads folder and checked against GitHub's checksum, then **Open installer** opens it. Drag MultiPost into Applications and replace the old one. Silent in-place updates on macOS need an Apple-signed app, which this project does not have yet.

For maintainers: pushing a `v*` tag publishes the release and uploads `latest.yml` and the installers that the updater reads. The workflow sets the update repository automatically. For a local build, set `repository.url` in `package.json` to your GitHub repo.

## Settings

Theme, keep running in the tray, start at login (installed app only), notifications, automatic `#Shorts` tag, default accounts that are pre-selected, hashtag sets, caption templates, and the local sign-in port (default 53682). If you change the port, update the redirect URI in each developer app.

## What each platform supports

| | Video | Images | Text only | Title | Max text | First comment | Analytics |
|---|---|---|---|---|---|---|---|
| YouTube | Yes (up to 12 h) | No | No | Yes (100) | 5,000 | No | Yes |
| Facebook Pages | Yes | Up to 10 | Yes | Yes | 63,206 | Yes | Yes |
| Instagram | Reels (3 s to 15 min) | No | No | No | 2,200 | Yes | Yes |
| Threads | Via public URL | Via public URL, 1 | Yes | No | 500 | No | Yes |
| TikTok | Yes (up to 10 min) | No | No | No | 2,200 | No | Yes |
| X | Yes (140 s) | Up to 4 | Yes | No | 280 | Yes | Yes |
| LinkedIn | Yes (10 min) | 1 | Yes | Yes | 3,000 | No | No |
| Bluesky | Yes (3 min) | Up to 4 | Yes | No | 300 | Yes | Partial |

## Troubleshooting

- **"Port 53682 is in use".** Another program uses the sign-in port. Change it in Settings and update the redirect URI in your developer apps.
- **The platform says the redirect URI is invalid.** It must match exactly, including `http`, `127.0.0.1` and the port. Some portals accept `http://localhost:53682/callback` but not `127.0.0.1`, or the other way around. If a portal only accepts HTTPS addresses (TikTok may), that platform cannot be connected with this version.
- **Google asks you to log in again after a week.** Your OAuth consent screen is still in Testing. Set it to In production (YouTube step 4).
- **"Session expired. Reconnect".** Click **Reconnect** on the account card. LinkedIn logins expire after 60 days, Bluesky and others if you revoke access.
- **Instagram or Facebook shows no accounts after login.** In the Facebook dialog you must select the Pages (and Instagram accounts) to share. Reconnect and tick them. Also confirm the Instagram account is Business or Creator and linked to the Page.
- **TikTok post is private.** Expected until TikTok audits your app. Change visibility in the TikTok app.
- **A video is rejected.** Read the message on the failed account. Common causes: too long for that platform, not MP4 or MOV with H.264, or over the size limit.
- **A platform's numbers are zero.** Not every platform returns every metric. Use Refresh in Content or Analytics, and check for an error banner at the top.
- **Uploads feel slow.** Large files upload in chunks at your internet's upload speed. Keep the app open until it finishes.

## Privacy and security

- No MultiPost server exists. The app talks only to the platforms you connect.
- Login tokens and your developer-app secrets are encrypted with your operating system's secure storage (Windows DPAPI, macOS Keychain). The app refuses to save them in plain text if that is unavailable.
- Drafts, the queue and cached analytics are stored in a local file in your user profile (`%APPDATA%\MultiPost` on Windows, `~/Library/Application Support/MultiPost` on macOS). Remove an account in the app to delete its saved login.
- Revoke access at any time in each platform's security settings.

## Build from source

Requires Node.js 22 or newer.

```
git clone <this repository>
cd multipost
npm install
npm run dev          # run in development
npm run typecheck
npm run dist:win     # Windows installer in release/ (on Windows)
npm run dist:mac     # macOS dmg in release/ (on a Mac)
```

Private builds can bake in developer-app credentials from a git-ignored `.env` (copy `.env.example`). Do not do this for public releases, anything inside a download can be extracted.

## Releases (GitHub Actions)

`.github/workflows/release.yml` assumes `multipost/` is the root of its own GitHub repository. If it lives inside a larger repo, move the workflow to that repo's `.github/workflows/` and add `working-directory: multipost`.

- Push to `main` or open a pull request: builds Windows and macOS (Intel and Apple Silicon) installers and attaches them to the workflow run.
- Push a tag: `git tag v1.0.0 && git push origin v1.0.0` builds both, sets the app version from the tag and publishes a GitHub Release.
- The workflow passes no credentials to the build. The macOS app is unsigned unless you add an Apple Developer ID certificate (`CSC_LINK`, `CSC_KEY_PASSWORD`) and notarization.

## Project layout

- `src/main`: Electron main process (storage, OAuth, scheduler and publisher, analytics, IPC).
- `src/main/providers`: one file per platform behind a shared `Provider` interface. Add a platform by implementing it, registering it in `providers/index.ts` and describing its limits in `shared/platforms.ts`.
- `src/shared`: types, platform limits, validation and setup instructions used by both sides.
- `src/renderer`: React user interface.

## Status

The platform integrations are written against each platform's public API documentation. Platform APIs change and review rules differ per account, so the first time you connect an account something may need adjusting, for example an API version or permission name. If a connection or post fails, open an issue with the exact error message shown in the app. LinkedIn's API version is the constant `LI_VERSION` in `src/main/providers/linkedin.ts`.

## License

MultiPost is free software under the [GNU General Public License v3.0](LICENSE) (GPL-3.0-only). You may use, study, change and share it. If you distribute a modified version, you must release its source under the same license. It comes with no warranty.

Copyright (C) Chirag Ganguli.
