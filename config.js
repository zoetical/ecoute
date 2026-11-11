// Where videos/covers live. Empty = same origin (local dev). Set to the R2 public URL in production.
const MEDIA_PROD = '';
const MEDIA_BASE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '' : MEDIA_PROD;
