// Password limits shared by the API handlers and the front end. Keep this file
// free of imports, so that Vite can bundle it.

export const MIN_PASSWORD_LENGTH = 6;

// bcrypt silently ignores bytes past 72. Reject longer passwords instead of
// accepting one that is not stored in full.
export const MAX_PASSWORD_BYTES = 72;
