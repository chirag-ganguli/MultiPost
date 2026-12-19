export type PlatformId =
  | 'youtube'
  | 'facebook'
  | 'instagram'
  | 'threads'
  | 'tiktok'
  | 'x'
  | 'linkedin'
  | 'bluesky'

export type Privacy = 'public' | 'unlisted' | 'private'

export interface PlatformInfo {
  id: PlatformId
  name: string
  color: string
  /** Max characters of the main caption/description. */
  maxCaption: number
  /** Max characters of the title, if the platform has titles. */
  maxTitle?: number
  hasTitle: boolean
  video: boolean
  image: boolean
  text: boolean
  maxImages: number
  maxVideoSeconds: number
  maxVideoMB: number
  minVideoSeconds?: number
  /** 'oauth' opens the browser, 'password' asks for handle + app password. */
  authType: 'oauth' | 'password'
  /** Developer app credentials are needed (client id/secret). */
  needsApp: boolean
  /** Where to create the developer app. */
  devUrl: string
  /** Redirect URI that must be registered in the developer app. */
  setupNote: string
  /** Platform supports a first-comment. */
  firstComment: boolean
  /** Platform supports unlisted/private. */
  privacyOptions: Privacy[]
  /** Media attached to a post must be reachable by a public URL (user supplies it). */
  mediaNeedsPublicUrl?: boolean
}

export interface Account {
  id: string
  platform: PlatformId
  externalId: string
  name: string
  handle: string
  avatar?: string
  followers?: number
  connectedAt: number
  /** Set when the stored token no longer works. */
  needsReconnect?: boolean
}

export interface MediaItem {
  path: string
  name: string
  size: number
  kind: 'video' | 'image'
  mime: string
  durationSec?: number
  width?: number
  height?: number
  /** data: URL thumbnail generated in the renderer. */
  thumb?: string
}

export interface PlatformOverride {
  caption?: string
  title?: string
  hashtags?: string
  firstComment?: string
  privacy?: Privacy
  /** Platform-specific extras, e.g. mediaUrl for Threads, tiktokDisclose etc. */
  extra?: Record<string, string>
}

export interface PostDraft {
  id: string
  media: MediaItem[]
  caption: string
  title: string
  hashtags: string
  firstComment: string
  privacy: Privacy
  targets: string[]
  overrides: Record<string, PlatformOverride>
  scheduledAt?: number
  createdAt: number
  updatedAt: number
}

export type TargetStatus =
  | 'scheduled'
  | 'queued'
  | 'uploading'
  | 'processing'
  | 'published'
  | 'failed'
  | 'canceled'

export interface TargetState {
  accountId: string
  platform: PlatformId
  status: TargetStatus
  progress: number
  attempts: number
  remoteId?: string
  url?: string
  error?: string
  message?: string
}

export interface PostJob {
  id: string
  draft: PostDraft
  status: 'scheduled' | 'running' | 'done' | 'partial' | 'failed' | 'canceled'
  targets: Record<string, TargetState>
  createdAt: number
  scheduledAt?: number
  finishedAt?: number
}

export interface Metrics {
  views: number
  likes: number
  comments: number
  shares: number
  saves: number
}

export interface RemotePost {
  id: string
  accountId: string
  platform: PlatformId
  title?: string
  text: string
  url: string
  thumbnail?: string
  publishedAt: number
  kind: 'video' | 'image' | 'text' | 'other'
  metrics: Metrics
}

export interface ConnectFields {
  identifier?: string
  password?: string
}

export interface Credentials {
  clientId: string
  clientSecret: string
}

export interface HashtagSet {
  id: string
  name: string
  tags: string
}

export interface CaptionTemplate {
  id: string
  name: string
  caption: string
}

export interface Settings {
  theme: 'system' | 'light' | 'dark'
  trayOnClose: boolean
  openAtLogin: boolean
  credentials: Partial<Record<PlatformId, Credentials>>
  hashtagSets: HashtagSet[]
  templates: CaptionTemplate[]
  /** Account ids pre-selected when composing. */
  defaultTargets: string[]
  autoShorts: boolean
  notifications: boolean
  autoCheckUpdates: boolean
  oauthPort: number
}

export interface AnalyticsRange {
  days: number
}

export interface DayPoint {
  date: string
  posts: number
  views: number
  engagement: number
}

export interface AccountSummary {
  accountId: string
  platform: PlatformId
  name: string
  followers: number
  followerDelta: number
  posts: number
  metrics: Metrics
  engagementRate: number
}

export interface AnalyticsSummary {
  rangeDays: number
  totals: Metrics & { posts: number; followers: number; followerDelta: number; engagementRate: number }
  previous: Metrics & { posts: number }
  byDay: DayPoint[]
  byAccount: AccountSummary[]
  byPlatform: { platform: PlatformId; views: number; engagement: number; posts: number }[]
  followerHistory: { date: string; followers: number }[]
  topPosts: RemotePost[]
  /** 7x24 matrix [weekday][hour] of average engagement, for the best-time heatmap. */
  heatmap: number[][]
  bestSlots: { weekday: number; hour: number; score: number }[]
  lastSync?: number
  errors: { accountId: string; message: string }[]
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'error' | 'unconfigured'
  currentVersion: string
  /** Newest release version, without the leading v. */
  version?: string
  notes?: string
  /** Release page on GitHub. */
  url?: string
  percent?: number
  error?: string
  checkedAt?: number
  /** in-app: download, install and restart (Windows). download: save the installer and open it (macOS). */
  mode: 'in-app' | 'download'
}

export interface JobEvent {
  job: PostJob
}
