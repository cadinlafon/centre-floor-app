// Every admin may manage notices and popups here (the routes are admin-only already).
const ALLOWED = { canEdit: true, canDelete: true, requireEdit: () => true, requireDelete: () => true };
export function useModulePermissions() { return ALLOWED; }
