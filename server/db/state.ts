/** The whole workspace in one read. Two people and a few hundred rows: one snapshot keeps the client simple. */
import type { Role, State } from '../../shared/types';
import { listActivity, seenFor } from './activity';
import { listBeats } from './beats';
import { listFiles, storageBytes, toClient } from './files';
import type { Q } from './index';
import { listLinks } from './links';
import { getPlatforms, listComments, listIdeas, listMembers, listReleases } from './misc';
import { listPosts } from './posts';
import { listTasks } from './tasks';

export async function buildState(q: Q, me: Role, opts: { thumbUrl: (path: string) => Promise<string | undefined>; warnBytes: number; driver: string }): Promise<State> {
  const files = await listFiles(q);
  const thumbs = await Promise.all(files.map((f) => (f.thumb_path ? opts.thumbUrl(f.thumb_path) : undefined)));
  return {
    me,
    members: await listMembers(q) as State['members'],
    platforms: await getPlatforms(q),
    beats: await listBeats(q),
    files: files.map((f, i) => toClient(f, thumbs[i])),
    posts: await listPosts(q),
    links: await listLinks(q),
    tasks: await listTasks(q),
    ideas: await listIdeas(q),
    releases: await listReleases(q),
    comments: await listComments(q),
    activity: await listActivity(q),
    seen: await seenFor(q, me),
    storage: { bytes: await storageBytes(q), warnBytes: opts.warnBytes, driver: opts.driver },
    now: Date.now(),
  };
}
