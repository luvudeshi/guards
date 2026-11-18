// Minimal typing for the Express app that hosts @devvit/analytics' official
// telemetry router (express is a peer dependency of that package).
declare module 'express' {
  import type { IncomingMessage, ServerResponse } from 'node:http';
  type Handler = (req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void) => void;
  type App = Handler & { use: (...handlers: unknown[]) => App; disable: (setting: string) => void };
  const express: () => App;
  export default express;
}
