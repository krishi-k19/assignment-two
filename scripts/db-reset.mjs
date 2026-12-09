// Destructive: drops ALL data and replays checked-in migrations (+ seed).
// Demands explicit confirmation unless --yes is passed.
import { createInterface } from "readline";
import { spawnSync } from "child_process";
import { loadDotEnv } from "./lib/envFile.mjs";

loadDotEnv();

const yes = process.argv.includes("--yes");

console.log("WARNING: `db:reset` is destructive.");
console.log(
  "It will DROP every table and delete ALL rows for the database in DATABASE_URL, then replay the checked-in migrations and the demo seed."
);

async function confirm() {
  if (yes) {
    return true;
  }
  if (!process.stdin.isTTY) {
    console.error(
      "Refusing to run non-interactively without --yes (no TTY available)."
    );
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((resolve) => {
    rl.question('Type "RESET" to delete all data, anything else to abort: ', resolve);
  });
  rl.close();
  return answer.trim() === "RESET";
}

confirm().then((confirmed) => {
  if (!confirmed) {
    console.log("Aborted — no data was changed.");
    return;
  }
  // shell: true is required on Windows — Node >= 18 refuses to spawn
  // .cmd/.bat files directly (EINVAL), which made resets silently no-op.
  const result = spawnSync(
    "npx.cmd",
    ["prisma", "migrate", "reset", "--force", "--skip-generate"],
    { stdio: "inherit", shell: true }
  );
  process.exitCode = result.status ?? 1;
});
