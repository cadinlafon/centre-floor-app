// Registration options and settings, shared by the Register page, Élan Admin → Registration
// and the `access` Netlify function. Stored in registrationSettings/public (anyone can read it,
// only admins write it). Pure functions only — no Firebase, no DOM.
//
// Every option still goes through the same steps: email code → admin approval → one-time
// secure link. What an option's `access` decides is what joining sets up:
//   studio  in-person member: set a password (no payment)
//   online  paid online member: set a password, choose a plan and pay; live classes use sessions
//   free    set a password, no payment, and live classes never use sessions

export const ACCESS_TYPES = {
  free: { label: 'Free', hint: 'No payment. Live classes don’t use sessions.' },
  studio: { label: 'Studio', hint: 'In-person member. No payment in the app.' },
  online: { label: 'Online (paid)', hint: 'Chooses a plan and pays when they join. Live classes use sessions.' },
};
export const ACCESS_IDS = Object.keys(ACCESS_TYPES);

export const CLASS_CHOICES = { monwed: 'Mon / Wed', tuethu: 'Tue / Thu', both: 'Both classes', online: 'Online (stream from anywhere)' };
export const CLASS_IDS = Object.keys(CLASS_CHOICES);

export const OPTION_STATUS = {
  open: { label: 'Open', hint: 'People can pick it.' },
  grayed: { label: 'Grayed out', hint: 'Shown, but can’t be picked.' },
  hidden: { label: 'Hidden', hint: 'Not shown at all.' },
};

export const DEFAULT_OPTIONS = Object.freeze({
  free: {
    name: 'Free access', icon: '🎁', badge: 'Free',
    description: 'Join Élan for free. You’ll still confirm your email and the studio approves your request — no payment needed.',
    access: 'free', askClass: true, classes: ['monwed', 'tuethu', 'both', 'online'], defaultClass: 'online',
    status: 'open', unavailableNote: '', highlight: true, sort: 1, builtIn: true,
  },
  studio: {
    name: 'Studio', icon: '🏛️', badge: 'Includes app access',
    description: 'Take classes in person at the studio. Your membership includes the full app.',
    access: 'studio', askClass: true, classes: ['monwed', 'tuethu', 'both'], defaultClass: 'monwed',
    status: 'grayed', unavailableNote: '', highlight: false, sort: 2, builtIn: true,
  },
  online: {
    name: 'Online only', icon: '📱', badge: '',
    description: 'Stream classes live from anywhere and use the whole app. Paid by the session.',
    access: 'online', askClass: false, classes: ['online'], defaultClass: 'online',
    status: 'grayed', unavailableNote: '', highlight: false, sort: 3, builtIn: true,
  },
});

export const DEFAULT_REGISTRATION = Object.freeze({
  open: true,
  closedMessage: 'Registration is closed right now. Please check back soon, or contact the studio.',
  title: 'Register',
  intro: 'Choose how you’d like to take class.',
  unavailableNote: 'Not available right now',
  doneMessage: '',
  linkHours: 72,
  showStudioSignupLink: true,
  showPlans: true,
  options: DEFAULT_OPTIONS,
});

export const LINK_HOURS = [24, 48, 72, 120, 168];

// Not trimmed here, so admins can type freely; Élan Admin trims when it saves.
const str = (v, max, fallback = '') => (typeof v === 'string' ? v.slice(0, max) : fallback);

export function normalizeOption(id, raw = {}) {
  const base = DEFAULT_OPTIONS[id] || {};
  const r = { ...base, ...(raw && typeof raw === 'object' ? raw : {}) };
  const access = ACCESS_IDS.includes(r.access) ? r.access : 'free';
  let classes = (Array.isArray(r.classes) ? r.classes : []).filter(c => CLASS_IDS.includes(c));
  if (access === 'online') classes = ['online'];
  if (!classes.length) classes = access === 'studio' ? ['monwed', 'tuethu', 'both'] : ['online'];
  classes = CLASS_IDS.filter(c => classes.includes(c));
  return {
    id,
    name: str(r.name, 60, 'Option'),
    icon: str(r.icon, 8),
    badge: str(r.badge, 30),
    description: str(r.description, 400),
    access,
    askClass: access !== 'online' && r.askClass !== false && classes.length > 1,
    classes,
    defaultClass: classes.includes(r.defaultClass) ? r.defaultClass : classes[0],
    status: OPTION_STATUS[r.status] ? r.status : 'open',
    unavailableNote: str(r.unavailableNote, 80),
    highlight: Boolean(r.highlight),
    sort: Number.isFinite(Number(r.sort)) ? Number(r.sort) : 0,
    builtIn: Boolean(DEFAULT_OPTIONS[id]),
  };
}

/** registrationSettings/public (or nothing yet) → complete settings with every option normalized. */
export function normalizeRegistration(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const hours = Math.round(Number(src.linkHours));
  const options = src.options && typeof src.options === 'object' ? src.options : DEFAULT_OPTIONS;
  return {
    open: src.open !== false,
    closedMessage: str(src.closedMessage, 400, DEFAULT_REGISTRATION.closedMessage),
    title: str(src.title, 60, DEFAULT_REGISTRATION.title),
    intro: str(src.intro, 200, DEFAULT_REGISTRATION.intro),
    unavailableNote: str(src.unavailableNote, 80, DEFAULT_REGISTRATION.unavailableNote),
    doneMessage: str(src.doneMessage, 400),
    linkHours: hours >= 1 && hours <= 168 ? hours : DEFAULT_REGISTRATION.linkHours,
    showStudioSignupLink: src.showStudioSignupLink !== false,
    showPlans: src.showPlans !== false,
    options: Object.fromEntries(Object.entries(options).filter(([id]) => /^[\w-]{1,40}$/.test(id)).map(([id, o]) => [id, normalizeOption(id, o)])),
  };
}

/** Options in display order. Hidden ones are left out unless `all`. */
export function optionList(settings, { all = false } = {}) {
  return Object.values(settings.options)
    .filter(o => all || o.status !== 'hidden')
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
}

export const isOpen = (settings, option) => Boolean(settings.open && option && option.status === 'open');

/** What the person gets told when an option can't be picked. */
export const unavailableText = (settings, option) => option.unavailableNote.trim() || settings.unavailableNote.trim() || 'Not available';

/** Trims every text field (used when saving). */
export function tidyRegistration(s) {
  const t = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
  return { ...t(s), options: Object.fromEntries(Object.entries(s.options || {}).map(([id, o]) => [id, t(o)])) };
}

/** A short, unique id for a new option. */
export function newOptionId(name, existing = {}) {
  const slug = String(name || 'option').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'option';
  let id = slug, n = 2;
  while (existing[id]) id = `${slug}-${n++}`;
  return id;
}

/** Membership stored on users/{uid} for each access type. */
export const membershipFor = (access) => (access === 'online' ? 'online' : access === 'free' ? 'free' : 'studio');

/** Does this member pay for live classes with sessions? */
export const paysPerSession = (profile) => profile?.class === 'online' && profile?.membership !== 'free';
