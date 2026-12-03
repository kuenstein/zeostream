import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleRegionalApiRequest } from '../_regionalCore.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleRegionalApiRequest(req, res);
}
