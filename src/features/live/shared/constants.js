// Shared by the member app, the Live Control Center (live/) and the Netlify functions.

export const LIVE_ROOM = 'elan-live';

export const SESSION_STATUS = { SCHEDULED: 'scheduled', LIVE: 'live', ENDED: 'ended', CANCELLED: 'cancelled' };

export const CATEGORIES = ['Barre', 'Cardio', 'Strength', 'Yoga', 'Stretch & Mobility', 'Dance', 'Core', 'Other'];

export const REACTIONS = ['👏', '❤️', '🔥', '💪', '😮', '😂'];

export const ANNOUNCEMENT_KINDS = {
  info: { label: 'Announcement', color: '#d97706' },
  warning: { label: 'Heads up', color: '#b45309' },
  maintenance: { label: 'Maintenance', color: '#6b7280' },
  emergency: { label: 'Urgent', color: '#dc2626' },
};

export const ISSUE_KINDS = [
  { value: 'video', label: 'Video is frozen or choppy' },
  { value: 'audio', label: 'No sound or bad audio' },
  { value: 'sync', label: 'Sound and picture are out of sync' },
  { value: 'connect', label: "Can't connect / keeps disconnecting" },
  { value: 'other', label: 'Something else' },
];

// Viewer quality choices. `layer` maps to LiveKit's simulcast layers.
export const VIEW_QUALITIES = [
  { value: 'auto', label: 'Auto' },
  { value: 'high', label: 'High (720p)' },
  { value: 'medium', label: 'Medium (360p)' },
  { value: 'low', label: 'Low (180p)' },
];

// Broadcast quality presets (admin).
export const BROADCAST_PRESETS = [
  { id: 'data-saver', label: 'Data saver', width: 640, height: 360, fps: 24, kbps: 700 },
  { id: 'standard', label: 'Standard 540p', width: 960, height: 540, fps: 30, kbps: 1500 },
  { id: 'hd', label: 'HD 720p', width: 1280, height: 720, fps: 30, kbps: 2500 },
  { id: 'full-hd', label: 'Full HD 1080p', width: 1920, height: 1080, fps: 30, kbps: 4500 },
];

export const DEFAULT_PRESET_ID = 'hd';

export const MAX_COMMENT_LENGTH = 300;
export const MAX_QUESTION_LENGTH = 300;

// How often things are written/checked.
export const HEARTBEAT_MS = 10_000;
export const STATS_SAMPLE_MS = 10_000;
export const VIEWER_FRESH_MS = 35_000;   // a viewer heartbeat older than this means "gone"
export const HOST_OFFLINE_GRACE_MS = 90_000;

export const isHostIdentity = (identity) => String(identity || '').startsWith('host-');
export const isSecondaryCamera = (identity) => /-cam\d+$/.test(String(identity || ''));
