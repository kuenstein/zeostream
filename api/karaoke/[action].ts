import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleKaraokeApiRequest } from '../_karaokeCore.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleKaraokeApiRequest(req, res);
}
