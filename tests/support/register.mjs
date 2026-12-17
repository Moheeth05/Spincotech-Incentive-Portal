// Lets `node --test` load the app's TypeScript server code directly: resolves the "@/..." path alias
// and extension-less relative imports to .ts files, and stubs Next's "server-only" marker.
import { register } from 'node:module';
register('./loader.mjs', import.meta.url);
