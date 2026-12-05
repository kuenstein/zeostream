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
import { handlePromoApiRequest } from './api/_promoCore.ts';
import { handleRegionalApiRequest } from './api/_regionalCore.ts';
import {
  handleSeoRenderRequest,
  handleSitemapRequest,
  isBotUserAgent,
} from './api/_seoCore.ts';
import { handleYoutubeApiRequest } from './api/_youtubeCore.ts';

const PORT = Number(process.env.PORT || 3000);

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    void handleSitemapRequest(req, res);
  });

  app.use('/api/seo/sitemap', (req: Request, res: Response) => {
    void handleSitemapRequest(req, res);
  });

  app.use('/api/seo/render', (req: Request, res: Response) => {
    void handleSeoRenderRequest(req, res);
  });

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

  app.use('/api/promo', (req: Request, res: Response) => {
    void handlePromoApiRequest(req, res);
  });

  app.get('/embed/v/:token', (req: Request, res: Response) => {
    void handlePlayerApiRequest(req, res);
  });

  app.use((req: Request, res: Response, next) => {
    if (
      req.method === 'GET' &&
      isBotUserAgent(req.headers['user-agent']) &&
      !req.path.startsWith('/api/') &&
      !req.path.startsWith('/assets/') &&
      !/\.[a-z0-9]{2,6}$/i.test(req.path) &&
      /^\/($|about|privacy|terms|dmca|collections(\/|$)|(watch|anime|movies|series|dramas)\/)/.test(
        req.path
      )
    ) {
      void handleSeoRenderRequest(req, res, req.path);
      return;
    }
    next();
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
