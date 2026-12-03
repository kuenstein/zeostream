import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleAdsApiRequest } from '../_adsCore.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleAdsApiRequest(req, res);
}
