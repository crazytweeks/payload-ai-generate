import type { ServerComponentProps } from 'payload';
import { aiPromptCollectionSlug } from '../collections';

import styles from './BeforeDashboardServer.module.css';

export const BeforeDashboardServer = async (props: ServerComponentProps) => {
  const { payload, req } = props;

  // Read as the viewing user so the prompt collection's read access applies.
  const { docs } = await payload.find({
    collection: aiPromptCollectionSlug,
    req,
    overrideAccess: false,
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
