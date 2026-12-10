import type { VideoState } from '../studio/bg-uploads';
import { yti } from './youtubei';

// Studio's word on videos the queue saved before their files were all sent (lib/studio/bg-uploads.ts
// V5): only status and length are asked (this mask answered in the owner's Chrome, 2026-12-10).
// At most 50 ids, the page size Studio's lists use; the watch asks about a run's worth at a time.
export async function videoStates(ids: string[]): Promise<VideoState[] | null> {
  if (!ids.length) return [];
  const j = await yti('creator/get_creator_videos', {
    failOnError: false, videoIds: ids.slice(0, 50), mask: { videoId: true, status: true, lengthSeconds: true },
  });
  return ((j.videos || []) as { videoId: string; status?: string; lengthSeconds?: string }[])
    .map((v) => ({ videoId: v.videoId, status: v.status || '', lengthSeconds: Number(v.lengthSeconds) || 0 }));
}
