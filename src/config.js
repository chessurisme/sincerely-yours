// Public configuration. The Client ID is meant to be public; the Client
// Secret from the downloaded JSON is NOT used by this app — never add it here.
export const GOOGLE_CLIENT_ID = '110234514002-pfkc13gl062k5rug14vgh7jbbfmpm14h.apps.googleusercontent.com';

// Narrow, non-sensitive scopes: profile name + the app's own hidden Drive folder.
export const GOOGLE_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/drive.appdata',
].join(' ');

export const BACKUP_FILE_NAME = 'sincerely-yours-backup.json';
export const EXPORT_SIGNATURE = 'sincerely-yours';
export const EXPORT_VERSION = 1;
export const DB_NAME = 'sincerely-yours';
export const DB_VERSION = 3; // 2-3: attachment files store
