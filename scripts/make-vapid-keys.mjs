// Makes the two notification keys for CV Studio. Run once on your laptop:   node scripts/make-vapid-keys.mjs
// Then put both lines into Render -> your service -> Environment. Keep the private key secret (never commit it).
import crypto from "crypto";
const ecdh = crypto.createECDH("prime256v1");
ecdh.generateKeys();
const b64u = (b) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
console.log(`VAPID_PUBLIC_KEY=${b64u(ecdh.getPublicKey())}`);
console.log(`VAPID_PRIVATE_KEY=${b64u(ecdh.getPrivateKey())}`);
console.log(`CV_FEED_SECRET=${b64u(crypto.randomBytes(32))}`);
