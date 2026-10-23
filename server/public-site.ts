import express from 'express';

// The public product page (deals.youyublue.top): static files from site/ only, on a port of its own, so
// nothing of the monitor (pages, APIs, data) can be reached through it. Read-only: GET and HEAD.
export function publicSite(dir: string) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.status(404).end(); return; }
    next();
  });
  app.use(express.static(dir, { dotfiles: 'deny', index: 'index.html', redirect: false, maxAge: '10m' }));
  app.use((_req, res) => { res.status(404).type('text/plain').send('Not found'); });
  app.use((_error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => { res.status(404).type('text/plain').send('Not found'); });
  return app;
}
