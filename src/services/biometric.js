// Biometric app-lock via the WebAuthn platform authenticator. Sincerely Yours
// has no server, so this doesn't authenticate an identity — it just asks the
// device to run its own biometric/PIN check (Face ID, Touch ID, Windows Hello,
// Android fingerprint) before the journal is shown, same as a screen lock.
import { db } from "../models/db.js";

function randomBytes(len) {
  return crypto.getRandomValues(new Uint8Array(len));
}
function fromB64url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(str.length + ((4 - (str.length % 4)) % 4), '=');
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

export async function isSupported() {
  if (!window.PublicKeyCredential || !navigator.credentials) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch (_) {
    return false;
  }
}

export function isEnabled() {
  return db.getSetting('biometricEnabled', false);
}

export async function enable() {
  const credential = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Sincerely Yours' },
      user: { id: randomBytes(16), name: 'sincerely-yours', displayName: 'Sincerely Yours' },
      challenge: randomBytes(32),
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60000,
    },
  });
  if (!credential) throw new Error('Could not set up biometric credentials.');
  await db.setSetting('biometricCredentialId', credential.id);
  await db.setSetting('biometricEnabled', true);
}

export async function disable() {
  await db.setSetting('biometricEnabled', false);
  await db.setSetting('biometricCredentialId', '');
}

export async function verify() {
  const id = await db.getSetting('biometricCredentialId', '');
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      allowCredentials: id ? [{ id: fromB64url(id), type: 'public-key' }] : [],
      userVerification: 'required',
      timeout: 60000,
    },
  });
  if (!assertion) throw new Error('Authentication failed.');
}
