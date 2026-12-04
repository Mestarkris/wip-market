import { createRequire } from "node:module"; import fs from "node:fs";
const require = createRequire(import.meta.url);
const { Keypair } = require("@solana/web3.js");
const p = process.argv[2];
if (fs.existsSync(p)) { console.log("exists", Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p,"utf8")))).publicKey.toBase58()); process.exit(0); }
const k = Keypair.generate(); fs.writeFileSync(p, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600 }); console.log(k.publicKey.toBase58());
