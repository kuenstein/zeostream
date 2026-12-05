import type { IncomingMessage, ServerResponse } from 'node:http';
import { handlePlayerApiRequest } from '../_playerCore.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handlePlayerApiRequest(req, res);
}
