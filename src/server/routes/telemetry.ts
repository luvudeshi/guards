import type { HttpBindings } from '@hono/node-server';
import { RESPONSE_ALREADY_SENT } from '@hono/node-server/utils/response';
import express from 'express';
import { telemetryRouter } from '@devvit/analytics/server/reddit';

/**
 * Devvit Journeys: the official telemetry router (Express) mounted under Hono.
 * It serves /api/telemetry/journey/{start,progress,interaction,end,app-ready}
 * for `telemetry` from @devvit/analytics/client/reddit, including the
 * user-progress notification signal the client relays to Reddit.
 */
const host = express();
host.disable('x-powered-by');
host.use(telemetryRouter);

export function telemetryHandler(c: { env: HttpBindings }): Promise<Response> {
  const { incoming, outgoing } = c.env;
  return new Promise((resolve) => {
    outgoing.once('finish', () => resolve(RESPONSE_ALREADY_SENT));
    outgoing.once('close', () => resolve(RESPONSE_ALREADY_SENT));
    host(incoming, outgoing, () => {
      if (!outgoing.headersSent) {
        outgoing.statusCode = 404;
        outgoing.setHeader('content-type', 'application/json');
        outgoing.end(JSON.stringify({ error: 'unknown telemetry route' }));
      }
    });
  });
}
