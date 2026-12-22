// Web Push for the CV Studio home-screen app (iPhone iOS 16.4+, and desktop browsers), written on Node's own
// crypto so no new npm package is needed: VAPID (RFC 8292) + aes128gcm payload encryption (RFC 8291).
// Keys: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY in Render (make them once with: node scripts/make-vapid-keys.mjs).
import crypto from "crypto";
import { deleteSub, listSubs, type PushSub } from "./store";

const b64u = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64u = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
export const pushEnabled = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
export const vapidPublicKey = () => process.env.VAPID_PUBLIC_KEY || "";

function vapidAuth(endpoint: string) {
  const pub = fromB64u(process.env.VAPID_PUBLIC_KEY as string);
  const key = crypto.createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d: process.env.VAPID_PRIVATE_KEY as string, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) } });
  const head = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: process.env.VAPID_SUBJECT || "mailto:cv-studio@h2ganesh.com" })));
  const sig = crypto.sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${b64u(pub)}`;
}
const hmac = (key: Buffer, data: Buffer) => crypto.createHmac("sha256", key).update(data).digest();
/** RFC 8291 aes128gcm: one record */
export function encrypt(sub: PushSub, payload: Buffer, salt = crypto.randomBytes(16)) {
  const ecdh = crypto.createECDH("prime256v1");
  const asPub = ecdh.generateKeys();
  const uaPub = fromB64u(sub.keys.p256dh), auth = fromB64u(sub.keys.auth);
  const shared = ecdh.computeSecret(uaPub);
  const ikm = hmac(hmac(auth, shared), Buffer.concat([Buffer.from("WebPush: info\0"), uaPub, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: aes128gcm\0"), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: nonce\0"), Buffer.from([1])])).subarray(0, 12);
  const c = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([payload, Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head, 0); head.writeUInt32BE(4096, 16); head.writeUInt8(asPub.length, 20);
  return Buffer.concat([head, asPub, ct]);
}
export interface PushMsg { title: string; body: string; url?: string; badge?: number; tag?: string }
/** send to every subscribed device; dead subscriptions are removed */
export async function sendPush(msg: PushMsg): Promise<{ sent: number; failed: number }> {
  if (!pushEnabled()) return { sent: 0, failed: 0 };
  const subs = await listSubs().catch(() => []);
  let sent = 0, failed = 0;
  for (const sub of subs) {
    try {
      const body = encrypt(sub, Buffer.from(JSON.stringify(msg)));
      const r = await fetch(sub.endpoint, { method: "POST", body, headers: { Authorization: vapidAuth(sub.endpoint), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "normal" } });
      if (r.status === 404 || r.status === 410) { await deleteSub(sub.endpoint); failed++; }
      else if (r.ok) sent++;
      else { failed++; console.error("[feed] push refused:", r.status, (await r.text()).slice(0, 200)); }
    } catch (e) { failed++; console.error("[feed] push failed:", e); }
  }
  return { sent, failed };
}
