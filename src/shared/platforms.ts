import type { PlatformId, PlatformInfo } from './types'

const REDIRECT = (port: number) => `http://127.0.0.1:${port}/callback`

export const DEFAULT_OAUTH_PORT = 53682
export const redirectUri = (port = DEFAULT_OAUTH_PORT) => REDIRECT(port)

export const PLATFORMS: Record<PlatformId, PlatformInfo> = {
  youtube: {
    id: 'youtube',
    name: 'YouTube',
    color: '#ff0033',
    maxCaption: 5000,
    maxTitle: 100,
    hasTitle: true,
    video: true,
    image: false,
    text: false,
    maxImages: 0,
    maxVideoSeconds: 12 * 3600,
    maxVideoMB: 20000,
    authType: 'oauth',
    needsApp: true,
    devUrl: 'https://console.cloud.google.com/apis/credentials',
    setupNote:
      'Create an OAuth client of type "Desktop app", enable YouTube Data API v3, and add the redirect URI.',
    firstComment: false,
    privacyOptions: ['public', 'unlisted', 'private']
  },
  facebook: {
    id: 'facebook',
    name: 'Facebook Pages',
    color: '#1877f2',
    maxCaption: 63206,
    hasTitle: true,
    maxTitle: 255,
    video: true,
    image: true,
    text: true,
    maxImages: 10,
    maxVideoSeconds: 4 * 3600,
    maxVideoMB: 10000,
    authType: 'oauth',
    needsApp: true,
    devUrl: 'https://developers.facebook.com/apps',
    setupNote:
      'Create a Meta app with Facebook Login, add the redirect URI under Valid OAuth Redirect URIs. One login connects Pages and linked Instagram accounts.',
    firstComment: true,
    privacyOptions: ['public']
  },
  instagram: {
    id: 'instagram',
    name: 'Instagram',
    color: '#e1306c',
    maxCaption: 2200,
    hasTitle: false,
    video: true,
    image: false,
    text: false,
    maxImages: 0,
    maxVideoSeconds: 900,
    minVideoSeconds: 3,
    maxVideoMB: 1000,
    authType: 'oauth',
    needsApp: true,
    devUrl: 'https://developers.facebook.com/apps',
    setupNote:
      'Instagram Business or Creator accounts linked to a Facebook Page. Connect through the Facebook Pages login (same Meta app).',
    firstComment: true,
    privacyOptions: ['public']
  },
  threads: {
    id: 'threads',
    name: 'Threads',
    color: '#9ca3af',
    maxCaption: 500,
    hasTitle: false,
    video: true,
    image: true,
    text: true,
    maxImages: 1,
    maxVideoSeconds: 300,
    maxVideoMB: 1000,
    authType: 'oauth',
    needsApp: true,
    devUrl: 'https://developers.facebook.com/apps',
    setupNote:
      'Add the Threads use case to a Meta app and register the redirect URI. Threads only accepts media from a public URL, so paste one per post.',
    firstComment: false,
    privacyOptions: ['public'],
    mediaNeedsPublicUrl: true
  },
  tiktok: {
    id: 'tiktok',
    name: 'TikTok',
    color: '#25f4ee',
    maxCaption: 2200,
    hasTitle: false,
    video: true,
    image: false,
    text: false,
    maxImages: 0,
    maxVideoSeconds: 600,
    maxVideoMB: 4000,
    authType: 'oauth',
    needsApp: true,
    devUrl: 'https://developers.tiktok.com/apps',
    setupNote:
      'Create an app with Login Kit and Content Posting API. Until TikTok audits the app, every post arrives private (Only me). You can make it public in the TikTok app afterwards.',
    firstComment: false,
    privacyOptions: ['public', 'unlisted', 'private']
  },
  x: {
    id: 'x',
    name: 'X (Twitter)',
    color: '#e5e7eb',
    maxCaption: 280,
    hasTitle: false,
    video: true,
    image: true,
    text: true,
    maxImages: 4,
    maxVideoSeconds: 140,
    maxVideoMB: 512,
    authType: 'oauth',
    needsApp: true,
    devUrl: 'https://developer.x.com/en/portal/dashboard',
    setupNote:
      'Create a project and app with OAuth 2.0 (Native App or Web App) and Read and Write permissions. X has no free API tier: posting is pay-per-use (about 1.5 cents per post, 20 cents if it contains a link).',
    firstComment: true,
    privacyOptions: ['public']
  },
  linkedin: {
    id: 'linkedin',
    name: 'LinkedIn',
    color: '#0a66c2',
    maxCaption: 3000,
    hasTitle: true,
    maxTitle: 200,
    video: true,
    image: true,
    text: true,
    maxImages: 1,
    maxVideoSeconds: 600,
    maxVideoMB: 5000,
    authType: 'oauth',
    needsApp: true,
    devUrl: 'https://www.linkedin.com/developers/apps',
    setupNote:
      'Create an app, add "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect" products, and register the redirect URL.',
    firstComment: false,
    privacyOptions: ['public']
  },
  bluesky: {
    id: 'bluesky',
    name: 'Bluesky',
    color: '#0085ff',
    maxCaption: 300,
    hasTitle: false,
    video: true,
    image: true,
    text: true,
    maxImages: 4,
    maxVideoSeconds: 180,
    maxVideoMB: 100,
    authType: 'password',
    needsApp: false,
    devUrl: 'https://bsky.app/settings/app-passwords',
    setupNote: 'No developer app needed. Create an App Password in Bluesky settings and use it here.',
    firstComment: true,
    privacyOptions: ['public']
  }
}

export const PLATFORM_LIST: PlatformInfo[] = Object.values(PLATFORMS)
