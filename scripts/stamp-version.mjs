import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";

const version = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], {
  encoding: "utf8",
}).trim();
for (const file of ["public/app.js", "public/sw.js"]) {
  const source = await readFile(file, "utf8");
  if (!source.includes("__BUILD_VERSION__"))
    throw new Error(`${file} has no version placeholder`);
  await writeFile(file, source.replaceAll("__BUILD_VERSION__", version));
}
await writeFile("public/version.json", JSON.stringify({ version }) + "\n");
console.log(`Stamped app version ${version}`);
