import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleSitemapRequest } from '../_seoCore.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleSitemapRequest(req, res);
}
