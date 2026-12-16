// Where members watch (the main app). Used for "view as member" links.
export const MEMBER_SITE_URL = (import.meta.env.VITE_MEMBER_SITE_URL || 'https://app.elanfitnessmethod.com').replace(/\/$/, '');

// True for the copy served inside the member app at /studio (see src/lib/appChooser.js).
export const IN_MEMBER_APP = import.meta.env.BASE_URL !== '/';
// "Switch app": the member app's "Member App or Admin?" screen.
export const CHOOSER_URL = IN_MEMBER_APP ? '/?choose=1' : `${MEMBER_SITE_URL}/?choose=1`;
