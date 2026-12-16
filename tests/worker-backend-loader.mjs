// `node --import ./tests/worker-backend-loader.mjs …` runs the server code in server/ on the
// stand-ins the Cloudflare Worker uses, while the tests keep using the real Admin SDK to set up
// and check the emulator's data. So both are held to the same tests.
import { registerHooks } from 'node:module';

process.env.WORKER_BACKEND = '1';

const compat = (file) => new URL(`../workers/notifications/src/compat/${file}`, import.meta.url).href;
const STAND_INS = {
  'firebase-admin/app': compat('app.js'),
  'firebase-admin/firestore': compat('firestore.js'),
  'firebase-admin/auth': compat('auth.js'),
  '@aws-sdk/client-s3': compat('s3.js'),
  '@aws-sdk/s3-request-presigner': compat('presigner.js'),
};

registerHooks({
  resolve(specifier, context, next) {
    if (STAND_INS[specifier] && /\/(server|workers)\//.test(context.parentURL || '')) return { url: STAND_INS[specifier], shortCircuit: true };
    return next(specifier, context);
  },
});
