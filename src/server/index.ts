import { Hono } from 'hono';
import { type HttpBindings, serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { api } from './routes/api.ts';
import { forms } from './routes/forms.ts';
import { menu } from './routes/menu.ts';
import { scheduler } from './routes/scheduler.ts';
import { triggers } from './routes/triggers.ts';
import { telemetryHandler } from './routes/telemetry.ts';

const app = new Hono<{ Bindings: HttpBindings }>();
const internal = new Hono();

internal.route('/menu', menu);
internal.route('/form', forms);
internal.route('/triggers', triggers);
internal.route('/scheduler', scheduler);

// Journeys telemetry must be registered before the game API.
app.all('/api/telemetry/*', (c) => telemetryHandler(c));
app.route('/api', api);
app.route('/internal', internal);

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
