import type { PlatformId } from './types'

/** Step-by-step instructions shown when a user connects a platform for the first time. */
export const SETUP_STEPS: Partial<Record<PlatformId, string[]>> = {
  youtube: [
    'Open Google Cloud Console and create a project.',
    'APIs & Services > Library: enable "YouTube Data API v3".',
    'OAuth consent screen: choose External, fill in the app name and your email, and add yourself under Test users.',
    'Then click Publish app (status In production). Otherwise Google expires your login every 7 days. The unverified warning screen is normal for personal use.',
    'Credentials > Create credentials > OAuth client ID > Application type "Desktop app".',
    'Copy the Client ID and Client secret below.'
  ],
  facebook: [
    'Open Meta for Developers, create an app (type Business) and add "Facebook Login".',
    'Facebook Login > Settings: add the redirect URI below to Valid OAuth Redirect URIs.',
    'App settings > Basic: copy the App ID and App secret below.',
    'While the app is in Development mode, only you and people you add under Roles can log in. That is fine for your own pages.',
    'Instagram: the account must be Business or Creator and linked to a Facebook Page.'
  ],
  threads: [
    'In your Meta app, add the "Access the Threads API" use case.',
    'Threads API settings: add the redirect URI below, and add yourself as a Threads tester.',
    'Copy the Threads app ID and Threads app secret (not the Facebook ones) below.'
  ],
  tiktok: [
    'Open TikTok for Developers and create an app.',
    'Add the Login Kit and Content Posting API products.',
    'Login Kit: add the redirect URI below.',
    'Copy the Client key and Client secret below. Until TikTok audits the app, posts are private.'
  ],
  x: [
    'Open the X Developer Portal and add credits (X has no free tier, posting is pay-per-use).',
    'Create a project and an app.',
    'User authentication settings: enable OAuth 2.0, type "Native App", permissions Read and write.',
    'Add the redirect URI below as the callback URL.',
    'Copy the OAuth 2.0 Client ID below. A secret is not needed for Native App.'
  ],
  linkedin: [
    'Open LinkedIn Developers and create an app (it needs a Company Page).',
    'Products: request "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect".',
    'Auth tab: add the redirect URI below.',
    'Copy the Client ID and Primary Client Secret below.'
  ]
}
