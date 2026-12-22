import type { Payload, PayloadRequest, User } from 'payload';
import { aiPromptCollectionSlug } from '../collections';

import styles from './BeforeDashboardServer.module.css';

type BeforeDashboardProps = {
  payload: Payload;
  /** Dashboard `serverProps` do not include `req`; only hosts that pass one explicitly provide it. */
  req?: PayloadRequest;
  user?: User | null;
};

export const BeforeDashboardServer = async ({ payload, req, user }: BeforeDashboardProps) => {
  // Read as the viewing user so the prompt collection's read access applies.
  // Dashboard `serverProps` provide `user` (the admin session) but not `req`.
  const { docs } = await payload.find({
    collection: aiPromptCollectionSlug,
    overrideAccess: false,
    user: user ?? null,
    ...(req ? { req } : {}),
  });

  return (
    <div className={styles.wrapper}>
      <h1>Added by the plugin: Before Dashboard Server</h1>
      Docs from Local API:
      {docs.map((doc) => (
        <div key={doc.id}>{doc.id}</div>
      ))}
    </div>
  );
};
