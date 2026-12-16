// Stands in for firebase-admin/app on Cloudflare: there is nothing to initialise, because the
// Firestore and Auth stand-ins sign each call with the service account themselves.
const apps = [];
export const getApps = () => apps;
export const initializeApp = (options = {}) => { const app = { options }; apps.push(app); return app; };
export const cert = (serviceAccount) => serviceAccount;
