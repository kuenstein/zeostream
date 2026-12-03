import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleDramasApiRequest } from '../_dramasCore.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleDramasApiRequest(req, res);
}
