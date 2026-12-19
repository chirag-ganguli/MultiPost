import type { PlatformId } from '@shared/types'
import { bluesky } from './bluesky'
import { facebook, instagram } from './meta'
import { linkedin } from './linkedin'
import { threads } from './threads'
import { tiktok } from './tiktok'
import type { Provider } from './types'
import { x } from './x'
import { youtube } from './youtube'

export const providers: Record<PlatformId, Provider> = { youtube, facebook, instagram, threads, tiktok, x, linkedin, bluesky }

/** Instagram is connected through the same Meta app as Facebook Pages. */
export const credentialKey = (p: PlatformId): PlatformId => (p === 'instagram' ? 'facebook' : p)
