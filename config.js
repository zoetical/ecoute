// Where videos/covers live. Empty = same origin (local dev). Set to the R2 public URL in production.
const MEDIA_PROD = 'https://pub-f61148c5cd7b4ec6b05ac4ff24d40c1d.r2.dev/';
const MEDIA_BASE = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '' : MEDIA_PROD;
