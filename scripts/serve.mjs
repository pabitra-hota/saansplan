// Start the colocated FastAPI engine before Next starts accepting requests.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";

const children = new Set();
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGTERM");
}
function launch(command, args, options) {
  const child = spawn(command, args, { stdio: "inherit", ...options });
  children.add(child);
  child.once("error", (error) => {
    console.error(error.message);
    stop(1);
  });
  child.once("exit", (code) => {
    children.delete(child);
    stop(code ?? 1);
  });
  return child;
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

if (!process.env.SAANSPLAN_ENGINE_URL) {
  const cwd = resolve("aimodel");
  const venv = resolve(
    cwd,
    process.platform === "win32"
      ? ".venv/Scripts/python.exe"
      : ".venv/bin/python",
  );
  const python =
    process.env.SAANSPLAN_PYTHON || (existsSync(venv) ? venv : "python3");
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  process.env.SAANSPLAN_ENGINE_URL = "http://127.0.0.1:" + port;
  launch(
    python,
    [
      "-m",
      "uvicorn",
      "saansplan.api.main:app",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    { cwd, env: { ...process.env, TZ: "Asia/Kolkata" } },
  );
  let ready = false;
  for (let i = 0; i < 120 && !stopping; i++) {
    try {
      const response = await fetch(
        process.env.SAANSPLAN_ENGINE_URL + "/api/health",
        { signal: AbortSignal.timeout(2000) },
      );
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      /* Python imports and model metadata are still loading. */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!ready && !stopping) {
    console.error("SaansPlan engine did not become ready.");
    stop(1);
  }
}
if (!stopping)
  launch(
    process.execPath,
    [resolve("node_modules/next/dist/bin/next"), ...process.argv.slice(2)],
    {},
  );
