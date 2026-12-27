import { resolve } from 'node:path';
import { loadConfig } from './config.js';
import { serveBureau } from './node.js';

const config = loadConfig();

const { port } = await serveBureau(config, { webRoot: resolve('dist/web') });
console.log(`Bureau listening on http://${config.host}:${port}`);
