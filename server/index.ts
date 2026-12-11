import { createApp } from './app.ts';
import { openDb } from './db.ts';

const port = Number(process.env.PORT) || 3001;
// Localhost only: demo credentials must not be reachable from the network.
createApp(openDb()).listen(port, '127.0.0.1', (error) => {
  if (error) throw error; // Express 5 reports a busy port here instead of throwing
  console.log(`API on http://localhost:${port}`);
});
