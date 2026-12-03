import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleYoutubeApiRequest } from '../_youtubeCore.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  await handleYoutubeApiRequest(req, res);
}
