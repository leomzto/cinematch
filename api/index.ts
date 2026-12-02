import type { IncomingMessage, ServerResponse } from 'node:http';
import backendHandler from '../apps/backend/dist/serverless';

export const config = {
  maxDuration: 30,
  api: {
    bodyParser: false,
  },
};

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  return backendHandler(req, res);
}
