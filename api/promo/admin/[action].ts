import type { IncomingMessage, ServerResponse } from 'node:http';
import { handlePromoApiRequest } from '../../_promoCore.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handlePromoApiRequest(req, res);
}
