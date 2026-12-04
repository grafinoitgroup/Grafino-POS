import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateWithServerGemini,
  hasServerGeminiApiKey,
  validateGenerateRequestBody,
} from './server/geminiClient.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '25mb' }));

  // Health & AI configuration status (never exposes any secret value)
  app.get('/api/gemini/status', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      serverKeyConfigured: hasServerGeminiApiKey(),
    });
  });

  // Server-side Gemini content generation endpoint
  app.post('/api/gemini/generate', async (req: Request, res: Response) => {
    const validated = validateGenerateRequestBody(req.body);
    if (!validated.ok) {
      res.status(validated.status).json({ error: validated.error });
      return;
    }

    const result = await generateWithServerGemini(validated.data);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.status(200).json({ text: result.text });
  });

  // Return clean JSON errors for malformed JSON or oversized payloads on /api/*
  app.use('/api', (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const errorObj = err as { status?: number; type?: string; message?: string };
    if (errorObj.type === 'entity.too.large' || errorObj.status === 413) {
      res.status(413).json({ error: 'Uploaded payload exceeds the 25 MB request limit.' });
      return;
    }
    if (errorObj.status === 400) {
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }
    res.status(500).json({ error: 'Unexpected server error while processing API request.' });
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        next();
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Grafino POS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Grafino POS server:', err);
  process.exit(1);
});
