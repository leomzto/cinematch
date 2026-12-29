import 'reflect-metadata';
import express, { type Express } from 'express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createNestApp } from './app.factory';

type ServerlessGlobal = typeof globalThis & {
  __cinematchServerlessExpress?: Express;
  __cinematchServerlessInit?: Promise<Express>;
};

const g = globalThis as ServerlessGlobal;

async function getInitializedExpressApp(): Promise<Express> {
  if (g.__cinematchServerlessExpress) {
    return g.__cinematchServerlessExpress;
  }

  if (!g.__cinematchServerlessInit) {
    g.__cinematchServerlessInit = (async () => {
      const expressApp = express();
      const nestApp = await createNestApp(expressApp);
      await nestApp.init();
      g.__cinematchServerlessExpress = expressApp;
      return expressApp;
    })().catch((err) => {
      g.__cinematchServerlessInit = undefined;
      throw err;
    });
  }

  return g.__cinematchServerlessInit;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getInitializedExpressApp();
  await new Promise<void>((resolve, reject) => {
    if (res.writableEnded) {
      resolve();
      return;
    }
    const cleanup = () => {
      res.removeListener('finish', onDone);
      res.removeListener('close', onDone);
      res.removeListener('error', onError);
    };
    const onDone = () => {
      cleanup();
      resolve();
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    res.once('finish', onDone);
    res.once('close', onDone);
    res.once('error', onError);
    app(req as Parameters<Express>[0], res as Parameters<Express>[1]);
  });
}
