import { existsSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { loadEnvFile } from "node:process";

if (existsSync("backend/.env")) loadEnvFile("backend/.env");
for (const name of ["SUPABASE_URL", "SUPABASE_ANON_KEY", "GEMINI_API_KEY"]) {
  if (!process.env[name]) throw new Error("Set " + name + " in backend/.env (see README.md)");
}
const port = process.env.PORT || "5000";
const uiPort = process.env.UI_PORT || "3000";
const node = process.execPath;
for (const dir of ["backend", "frontend"]) {
  if (!existsSync(dir + "/node_modules/.package-lock.json")) {
    const install = spawnSync(node, [process.env.npm_execpath!, "ci"], { cwd: dir, stdio: "inherit" });
    if (install.status !== 0) process.exit(1);
  }
}
const api = spawn(node, ["--import", "tsx", "src/server.ts"], {
  cwd: "backend", stdio: "inherit",
  env: { ...process.env, PORT: port, FRONTEND_URL: process.env.FRONTEND_URL || "http://localhost:" + uiPort }
});
const uiEnv: NodeJS.ProcessEnv = { ...process.env, NEXT_PUBLIC_API_URL: "http://localhost:" + port };
for (const key of Object.keys(uiEnv)) {
  if (/^(GEMINI_|SUPABASE_|TEST_USER_)/.test(key)) delete uiEnv[key];
}
const web = spawn(node, ["node_modules/next/dist/bin/next", "dev", "-p", uiPort], {
  cwd: "frontend", stdio: "inherit", env: uiEnv
});
let stopping = false;
function stop(code: number) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of [api, web]) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}
for (const child of [api, web]) {
  child.on("exit", code => stop(code ?? 1));
  child.on("error", err => { console.error(err.message); stop(1); });
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
