import { createECDH } from "node:crypto";

const par = createECDH("prime256v1");
par.generateKeys();
const privada = par.getPrivateKey().toString("hex").padStart(64, "0");

console.log(`VAPID_PUBLIC_KEY=${par.getPublicKey().toString("base64url")}`);
console.log(`VAPID_PRIVATE_KEY=${Buffer.from(privada, "hex").toString("base64url")}`);
