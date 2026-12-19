# MultiPost

Post one video, image or text to several social platforms at once, and see all your analytics in one place. Desktop app for Windows and macOS. No server and no account: your logins and data stay on your computer.

**Platforms:** YouTube, Facebook Pages, Instagram, Threads, TikTok, X, LinkedIn, Bluesky.

## Download

Get the latest installer from the [Releases page](https://github.com/chirag-ganguli/MultiPost/releases/latest).

| System | File |
|---|---|
| Windows | `MultiPost-Setup-<version>-win-x64.exe` |
| macOS, Apple Silicon | `MultiPost-<version>-mac-arm64.dmg` |
| macOS, Intel | `MultiPost-<version>-mac-x64.dmg` |

The builds are not code-signed yet. On Windows, SmartScreen may warn about an unknown publisher: choose **More info > Run anyway**. On macOS, right-click the app and choose **Open**, or run `xattr -cr /Applications/MultiPost.app` once.

MultiPost checks GitHub for new releases and shows an update card in the sidebar. On Windows it installs the update and restarts. On macOS it downloads the new `.dmg` for you to open. You can turn this off in Settings.

## Features

- Write once and post to every selected account, or customize the title, text, hashtags, first comment and visibility per platform.
- Live checks per platform (length, duration, size, required fields) and a preview before you post.
- Post now or schedule. Queue, calendar, reschedule, retry failed accounts, duplicate.
- Chunked uploads with per-platform progress, automatic retry on network errors, and cancel.
- Content library across all accounts with search, filters and sorting.
- Analytics: views, engagement, followers and growth, per-account and per-platform breakdowns, top posts, best time to post, CSV export.
- Drafts, caption templates, hashtag sets, light and dark themes, tray mode so scheduled posts keep running.

## Connecting accounts

Nothing secret can ship in a public download, so you connect with your own free developer app, then sign in through the platform's normal login page. MultiPost never sees your password. Your app's Client ID and secret are stored encrypted with your operating system's keychain.

In the app, open **Accounts** and click **Connect** on a platform. It shows the exact steps and the redirect URI to register (`http://127.0.0.1:53682/callback` by default). Bluesky needs only an App Password.

| Platform | Cost | Notes |
|---|---|---|
| YouTube | Free | Set the Google OAuth consent screen to **In production**, or Google signs you out every 7 days. |
| Facebook Pages | Free | Pages only, not personal profiles. |
| Instagram | Free | Business or Creator account linked to a Page. Reels (video) only. Connects through the Facebook login. |
| Threads | Free | Media must come from a public URL you paste in. Text posts work as is. |
| TikTok | Free | Until TikTok audits your app, posts arrive private. Make them public in the TikTok app. |
| X | Paid | No free API tier. Pay-per-use credits, about $0.015 per post, $0.20 with a link. |
| LinkedIn | Free | Personal profile only. LinkedIn exposes no analytics through free access. |
| Bluesky | Free | App Password, no developer app. |

Prices and limits are set by the platforms and change. Scheduled posts publish only while MultiPost is running. Closing the window keeps it in the tray.

## Build from source

Requires Node.js 22 or newer.

```
git clone https://github.com/chirag-ganguli/MultiPost.git
cd MultiPost
npm install
npm run dev        # run in development
npm run typecheck
npm run dist:win   # installer in release/ (on Windows)
npm run dist:mac   # dmg in release/ (on a Mac)
```

Pushing a `v*` tag builds the Windows and macOS installers with GitHub Actions and publishes a release (`git tag v1.0.1 && git push origin v1.0.1`).

Code layout: `src/main` (Electron main process), `src/main/providers` (one file per platform), `src/shared` (types and platform limits), `src/renderer` (React UI).

## Contributing

The platform integrations follow each platform's public API docs, and APIs change. If a connection or post fails, please [open an issue](https://github.com/chirag-ganguli/MultiPost/issues) with the error shown in the app.

## License

[GPL-3.0](LICENSE)
