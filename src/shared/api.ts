import type {
  Account,
  AnalyticsSummary,
  ConnectFields,
  MediaItem,
  PlatformId,
  PostDraft,
  PostJob,
  UpdateState,
  RemotePost,
  Settings
} from './types'

export interface Api {
  os: string
  accounts: {
    list(): Promise<Account[]>
    connect(platform: PlatformId, fields?: ConnectFields): Promise<Account[]>
    cancelConnect(): Promise<void>
    remove(id: string): Promise<void>
  }
  updates: {
    state(): Promise<UpdateState>
    check(): Promise<UpdateState>
    install(): Promise<UpdateState>
    restart(): Promise<UpdateState>
    onState(cb: (s: UpdateState) => void): () => void
  }
  platforms: {
    status(): Promise<Record<PlatformId, 'custom' | 'bundled' | 'none' | 'not-needed'>>
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
  }
  media: {
    pick(): Promise<MediaItem[]>
    register(paths: string[]): Promise<MediaItem[]>
    pathForFile(file: File): string
    url(path: string): string
  }
  jobs: {
    list(): Promise<PostJob[]>
    create(draft: PostDraft): Promise<PostJob>
    cancel(id: string): Promise<void>
    retry(id: string, accountId?: string): Promise<void>
    reschedule(id: string, at: number | null): Promise<void>
    remove(id: string): Promise<void>
  }
  drafts: {
    list(): Promise<PostDraft[]>
    save(draft: PostDraft): Promise<PostDraft>
    remove(id: string): Promise<void>
  }
  content: {
    list(refresh?: boolean): Promise<{ posts: RemotePost[]; errors: { accountId: string; message: string }[] }>
  }
  analytics: {
    get(days: number, refresh?: boolean): Promise<AnalyticsSummary>
    exportCsv(): Promise<string | null>
  }
  open(url: string): Promise<void>
  onJob(cb: (job: PostJob) => void): () => void
}
