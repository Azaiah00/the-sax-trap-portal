/**
 * Seam for automatic posting. Posting is done by hand on each platform in v1: the portal keeps the
 * right file, caption and link one tap away. A scheduler (for example Metricool) can be wired in
 * here later by implementing Publisher and calling it when a post reaches its scheduled time.
 */
import type { Post } from '../../shared/types';

export interface PublishInput { post: Post; caption: string; fileUrl: string | null }
export interface PublishResult { ok: boolean; url?: string; error?: string }
export interface Publisher { id: string; publish(input: PublishInput): Promise<PublishResult> }

/** No publishers are registered in v1. */
export const publishers: Record<string, Publisher> = {};
