import type { IncomingMessage } from 'node:http';
import { verifyRequestSession } from '@/lib/auth';
import { verifyTokenValue } from '@/lib/cli-token';

export const verifyRequestAuth = async (request: IncomingMessage): Promise<boolean> => {
  const cliToken = request.headers['x-pmux-token'];
  if (typeof cliToken === 'string' && verifyTokenValue(cliToken)) return true;
  return verifyRequestSession(request.headers.cookie);
};
