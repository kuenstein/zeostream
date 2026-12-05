import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import { handleAdultApiRequest } from './api/_adultCore.ts';
import { handleAdsApiRequest } from './api/_adsCore.ts';
import { handleDramasApiRequest } from './api/_dramasCore.ts';
import { handleKaraokeApiRequest } from './api/_karaokeCore.ts';
import { handlePlayerApiRequest } from './api/_playerCore.ts';
import { handleRegionalApiRequest } from './api/_regionalCore.ts';
import { handleYoutubeApiRequest } from './api/_youtubeCore.ts';

const PORT = Number(process.env.PORT || 3000);

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/dramas', (req: Request, res: Response) => {
    void handleDramasApiRequest(req, res);
  });

  app.use('/api/regional', (req: Request, res: Response) => {
    void handleRegionalApiRequest(req, res);
  });

  app.use('/api/karaoke', (req: Request, res: Response) => {
    void handleKaraokeApiRequest(req, res);
  });

  app.use('/api/adult', (req: Request, res: Response) => {
    void handleAdultApiRequest(req, res);
  });

  app.use('/api/ads', (req: Request, res: Response) => {
    void handleAdsApiRequest(req, res);
  });

  app.use('/api/youtube', (req: Request, res: Response) => {
    void handleYoutubeApiRequest(req, res);
  });

  app.use('/api/player', (req: Request, res: Response) => {
    void handlePlayerApiRequest(req, res);
  });

  app.get('/embed/v/:token', (req: Request, res: Response) => {
    void handlePlayerApiRequest(req, res);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      }),
    );
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ success: false, message: 'API route not found.' });
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output missing. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ZeoStream server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
