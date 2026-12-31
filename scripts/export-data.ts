import { writeFileSync } from "node:fs";
import { exportBundle } from "../src/lib/worker/bundle.ts";

const out = process.argv[2] || "data/desk-export.json";
const bundle = await exportBundle(process.env.EXPORT_SOURCE || "cli");
writeFileSync(out, JSON.stringify(bundle, null, 2));
console.log(JSON.stringify({ out, checksums: bundle.checksums }, null, 2));
