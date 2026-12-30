// Photo diagnosis through the local OpenCode CLI (`opencode run -m opencode/<model> "<prompt>" -f photo.jpg`).
// OpenCode's free models only answer requests from OpenCode itself, so the server runs the CLI rather
// than calling the Zen API. It exists only where the CLI is installed and signed in (this laptop, not
// Vercel); everywhere else, and whenever it fails, the next provider in the chain answers.
//
// `opencode run` is a coding agent that can run commands and edit files. A photo or crop name could carry
// instructions, so every run happens in a fresh, empty temp folder whose opencode.json puts every tool on
// "ask" — a non-interactive run rejects every ask, so bash/write/edit calls fail (tested: no file appears) —
// with a minimal environment (no server secrets), --pure (no plugins), no shell, a hard timeout, one run
// at a time. Tools are "ask", not "deny": OpenCode's free tier refuses requests whose tool list was
// stripped (anomalyco/opencode#51315), and `read` stays allowed for the same reason, limited to the folder.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiRequest } from "../src/lib/ai-core.ts";

const env = (key: string) => process.env[key]?.trim() || "";

/** Free OpenCode models that read images, tried in order (OPENCODE_CLI_MODELS, comma-separated). */
export const opencodeCliModels = () =>
  (env("OPENCODE_CLI_MODELS") || "mimo-v2.6-flash-free,space-bunny-free").split(",").map((model) => model.trim()).filter(Boolean);

const SANDBOX_CONFIG = JSON.stringify({
  $schema: "https://opencode.ai/config.json",
  permission: { "*": "ask", read: "allow", external_directory: "deny" },
  share: "disabled",
  autoupdate: false,
});

/** The model's answer from `--format json` output: every text part, in order. Throws on an error event. */
function answerFrom(output: string) {
  const parts: string[] = [];
  for (const line of output.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    let event: { type?: string; part?: { text?: string }; error?: { data?: { message?: string }; name?: string } };
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type === "error") throw new Error(event.error?.data?.message || event.error?.name || "OpenCode failed.");
    if (event.type === "text" && event.part?.text) parts.push(event.part.text);
  }
  return parts.join("\n").trim();
}

let installed: boolean | null = null;
let busy = false;
/** After a refusal (not signed in, free tier closed) the CLI is skipped for a while instead of slowing every scan. */
let unavailableUntil = 0;
let lastProblem = "";

function run(args: string[], options: { cwd: string; timeoutMs: number }): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile("opencode", args, {
      cwd: options.cwd,
      timeout: options.timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      // Only what the CLI needs to find its install and sign-in; never the server's API keys.
      env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME ?? "", XDG_DATA_HOME: process.env.XDG_DATA_HOME ?? "", LANG: process.env.LANG ?? "C.UTF-8", NO_COLOR: "1", TERM: "dumb" },
    }, (error, stdout, stderr) => {
      const output = `${stdout}\n${stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
      if (error) {
        // The reason is an "error" event on stdout (JSON format); never echo the command line, which holds the prompt.
        let reason = "";
        try {
          answerFrom(output);
        } catch (problem) {
          reason = problem instanceof Error ? problem.message : "";
        }
        const timedOut = (error as NodeJS.ErrnoException & { killed?: boolean }).killed;
        reject(new Error(reason || output.match(/Error:\s*(.+)/)?.[1]?.trim() || (timedOut ? "OpenCode took too long to answer." : "OpenCode exited with an error.")));
      }
      else resolve(output);
    });
    child.stdin?.end();
  });
}

/** True when the CLI can be tried now: switched on, installed, not busy and not recently refused. */
export async function opencodeCliReady() {
  if (env("OPENCODE_CLI").toLowerCase() === "off" || env("VERCEL")) return false;
  if (busy || Date.now() < unavailableUntil) return false;
  if (installed === null) installed = await run(["--version"], { cwd: tmpdir(), timeoutMs: 10_000 }).then(() => true, () => false);
  return installed;
}

export const opencodeCliStatus = () => ({ unavailableFor: Math.max(0, Math.ceil((unavailableUntil - Date.now()) / 1000)), lastProblem });

/** One diagnosis from the CLI. Throws on any failure so the caller moves to the next provider. */
export async function askOpencodeCli(request: AiRequest, model: string, timeoutMs: number): Promise<string> {
  if (!request.image) throw new Error("The OpenCode CLI is only used for photos.");
  busy = true;
  const folder = await mkdtemp(join(tmpdir(), "kisaansathi-opencode-"));
  try {
    await writeFile(join(folder, "opencode.json"), SANDBOX_CONFIG);
    const photo = join(folder, `photo.${request.image.mediaType.split("/")[1] === "png" ? "png" : request.image.mediaType.split("/")[1] === "webp" ? "webp" : "jpg"}`);
    await writeFile(photo, Buffer.from(request.image.data, "base64"));
    const task = request.turns.filter((turn) => turn.role === "user").map((turn) => turn.content).join("\n\n");
    const prompt = [
      request.system,
      task,
      "Look only at the attached photo. Do not use any tools.",
      request.schema ? `Reply with only one JSON object that matches this JSON schema, with no other text:\n${JSON.stringify(request.schema)}` : "",
    ].filter(Boolean).join("\n\n");
    // The prompt goes before -f: -f takes a list, and anything after it would be read as more files.
    const output = await run(["run", "--pure", "--format", "json", "--dir", folder, "-m", `opencode/${model}`, prompt, "-f", photo], { cwd: folder, timeoutMs });
    const answer = answerFrom(output);
    if (!answer.includes("{")) throw new Error("OpenCode answered without a diagnosis.");
    return answer;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    lastProblem = message;
    // Refusals (not signed in, free tier closed to this client) won't fix themselves in a minute.
    if (/free tier|credential|unauthori[sz]ed|login|auth/i.test(message)) unavailableUntil = Date.now() + 10 * 60_000;
    throw error;
  } finally {
    busy = false;
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
