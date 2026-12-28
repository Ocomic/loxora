#!/usr/bin/env node
// Crew chat spike (RFC-012 draft, research only): a group chat in the terminal between the
// captain, Claude, and GPT. Each model answers through its provider's own command line tool,
// signed in by the captain: Claude Code (`claude`) and Codex (`codex`). This script never
// reads, stores, or forwards any sign-in data; it only starts the official programs.
//
// Not part of the product. Node 22 or later, no dependencies.
//
//   node docs/research/crew-chat/talk.mjs --captain Oliver
//
// What leaves this computer: the text of this conversation, sent to Anthropic (Claude) and
// OpenAI (GPT) by their programs. Claude Code runs without any tools (`--tools ""`). Codex has
// no switch for that: its read-only sandbox blocks changes, but its shell commands can still
// read files that this Windows account can read. The consent question says so.

import { spawn } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { stdin, stdout, argv, platform, exit } from "node:process";

const HELP = `Crew chat spike: the captain, Claude, and GPT in one conversation.

Usage: node docs/research/crew-chat/talk.mjs [options]

  --captain <name>      your name in the chat (default: Captain)
  --lang de|en          language of the replies (default: de)
  --only claude|gpt     invite only one of the two
  --claude-model <id>   model for Claude Code (default: its own default)
  --gpt-model <id>      model for Codex (default: its own default)
  --max-turns <n>       model messages after one captain message, 1 to 8 (default: 4)
  --timeout <seconds>   wait per answer (default: 180)
  --yes                 skip the consent question
  --help                this text

In the chat:
  @claude / @gpt        address one member; without a mention all members answer in turn
  /weiter (/more)       one more round without a new message from you
  /ende (/quit)         end the chat`;

const MEMBERS = {
  claude: { name: "Claude", provider: "Anthropic", program: "claude" },
  gpt: { name: "GPT", provider: "OpenAI", program: "codex" },
};
const ORDER = ["claude", "gpt"];
const SAFE_ID = /^[A-Za-z0-9._:-]{1,80}$/;
const TRANSCRIPT_LIMIT = 16000; // characters of history sent with each turn

function parseArgs(args) {
  const options = {
    captain: "Captain",
    lang: "de",
    only: null,
    models: { claude: null, gpt: null },
    maxTurns: 4,
    timeoutMs: 180_000,
    yes: false,
  };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    const value = () => {
      const next = args[i + 1];
      if (next === undefined) fail(`${arg} needs a value`);
      i += 1;
      return next;
    };
    switch (arg) {
      case "--captain":
        options.captain = value().trim().slice(0, 40) || "Captain";
        break;
      case "--lang":
        options.lang = value();
        if (!["de", "en"].includes(options.lang)) fail("--lang must be de or en");
        break;
      case "--only":
        options.only = value();
        if (!ORDER.includes(options.only)) fail("--only must be claude or gpt");
        break;
      case "--claude-model":
        options.models.claude = safeId(value(), arg);
        break;
      case "--gpt-model":
        options.models.gpt = safeId(value(), arg);
        break;
      case "--max-turns":
        options.maxTurns = Number(value());
        if (!Number.isInteger(options.maxTurns) || options.maxTurns < 1 || options.maxTurns > 8) {
          fail("--max-turns must be a whole number from 1 to 8");
        }
        break;
      case "--timeout":
        options.timeoutMs = Number(value()) * 1000;
        if (!Number.isFinite(options.timeoutMs) || options.timeoutMs < 10_000) {
          fail("--timeout must be at least 10 seconds");
        }
        break;
      case "--yes":
        options.yes = true;
        break;
      case "--help":
      case "-h":
        console.log(HELP);
        exit(0);
        break;
      default:
        fail(`Unknown option ${arg}\n\n${HELP}`);
    }
  }
  return options;
}

function safeId(text, flag) {
  // Model ids reach a command line (through the Windows shell), so only plain ids pass.
  if (!SAFE_ID.test(text)) fail(`${flag}: only letters, digits, and . _ : - are allowed`);
  return text;
}

function fail(message) {
  console.error(message);
  exit(2);
}

/**
 * Runs a program with arguments that never contain conversation text; the prompt goes in on
 * standard input. On Windows the programs are often `.cmd` files, which need the shell.
 */
function run(program, args, { input = "", cwd, timeoutMs }) {
  return new Promise((done) => {
    const child = spawn(program, args, {
      cwd,
      shell: platform === "win32",
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      done({ code: null, out, err, timedOut: true });
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.stderr.on("data", (chunk) => {
      err += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      done({ code: null, out, err: String(error.message), missing: error.code === "ENOENT" });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code, out, err, timedOut: false });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

async function checkSignIn(key, cwd) {
  if (key === "claude") {
    const result = await run("claude", ["auth", "status"], { cwd, timeoutMs: 30_000 });
    if (result.missing || (result.code !== 0 && !result.out)) return "missing";
    try {
      return JSON.parse(result.out).loggedIn ? "ok" : "signedOut";
    } catch {
      return result.code === 0 ? "ok" : "signedOut";
    }
  }
  const result = await run("codex", ["login", "status"], { cwd, timeoutMs: 30_000 });
  if (result.missing || /not recognized|not found/i.test(result.err)) return "missing";
  return result.code === 0 ? "ok" : "signedOut";
}

const SIGN_IN_HINT = {
  claude: {
    missing:
      "Claude Code ist nicht installiert. Installation: https://code.claude.com/docs (Abschnitt Setup).",
    signedOut:
      "Claude Code ist nicht angemeldet. Neues PowerShell-Fenster, `claude` eintippen, mit dem Claude-Abo anmelden, dann `/exit`.",
  },
  gpt: {
    missing: "Codex ist nicht installiert. Installation: `npm install -g @openai/codex`.",
    signedOut:
      'Codex ist nicht angemeldet. Neues PowerShell-Fenster, `codex login` eintippen und "Sign in with ChatGPT" wählen.',
  },
};

function instructions(key, options, members) {
  const me = MEMBERS[key].name;
  const others = members
    .filter((other) => other !== key)
    .map((other) => `@${MEMBERS[other].name.toLowerCase()} (${MEMBERS[other].name})`);
  const language = options.lang === "de" ? "German" : "English";
  return [
    `You are ${me}, a member of a group chat in Loxora, a local app.`,
    `The other members are the captain ${options.captain} (a human)${others.length ? ` and ${others.join(", ")}` : ""}.`,
    "Everyone reads every message. Write only your own next chat message: no name prefix, no quoting the transcript, no speaking for anyone else.",
    `Write in ${language}, in plain chat style, usually under 120 words. Disagree openly when you see it differently.`,
    "You have no tools and no files in this chat; say so if something would need them.",
    others.length
      ? `Mention another member with @name only when you want that member to answer next. The captain decides; ask ${options.captain} when you need a decision.`
      : `Ask ${options.captain} when you need a decision.`,
  ].join("\n");
}

function transcriptText(history) {
  const lines = [];
  let size = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const line = `[${history[i].author}]: ${history[i].text}`;
    if (size + line.length > TRANSCRIPT_LIMIT && lines.length > 0) {
      lines.unshift("[…earlier messages left out…]");
      break;
    }
    lines.unshift(line);
    size += line.length + 1;
  }
  return lines.join("\n\n");
}

async function ask(key, options, members, history, cwd) {
  const prompt = `${instructions(key, options, members)}\n\n--- Chat so far ---\n${transcriptText(history)}\n--- End of chat ---\n\nYour message as ${MEMBERS[key].name}:`;
  if (key === "claude") {
    const args = [
      "-p",
      "--output-format",
      "json",
      "--tools",
      '""',
      "--no-session-persistence",
      "--strict-mcp-config",
    ];
    if (platform !== "win32") args[4] = "";
    if (options.models.claude) args.push("--model", options.models.claude);
    const result = await run("claude", args, { input: prompt, cwd, timeoutMs: options.timeoutMs });
    if (result.timedOut) return { error: "no answer in time" };
    try {
      const json = JSON.parse(result.out);
      if (json.is_error) return { error: String(json.result ?? "error").slice(0, 300) };
      return { text: String(json.result ?? "").trim() };
    } catch {
      return { error: (result.err || result.out || `exit ${result.code}`).trim().slice(0, 300) };
    }
  }
  const outFile = "last-message.txt";
  rmSync(join(cwd, outFile), { force: true });
  const args = [
    "exec",
    "--skip-git-repo-check",
    "--ephemeral",
    "--sandbox",
    "read-only",
    "--color",
    "never",
    "-o",
    outFile,
  ];
  if (options.models.gpt) args.push("--model", options.models.gpt);
  args.push("-");
  const result = await run("codex", args, { input: prompt, cwd, timeoutMs: options.timeoutMs });
  if (result.timedOut) return { error: "no answer in time" };
  let text = "";
  try {
    text = readFileSync(join(cwd, outFile), "utf8").trim();
  } catch {
    text = "";
  }
  if (result.code !== 0 || !text) {
    return {
      error: (result.err || result.out || `exit ${result.code}`)
        .trim()
        .split("\n")
        .slice(-3)
        .join(" ")
        .slice(0, 300),
    };
  }
  return { text };
}

function mentioned(text, members) {
  const found = [];
  for (const key of members) {
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}_])@${MEMBERS[key].name}(?![\\p{L}\\p{N}_])`,
      "iu",
    );
    if (pattern.test(text)) found.push(key);
  }
  return found;
}

async function main() {
  const options = parseArgs(argv.slice(2));
  const members = options.only ? [options.only] : [...ORDER];
  const cwd = mkdtempSync(join(tmpdir(), "loxora-crew-"));
  const logDir = resolve("var", "crew-chat");
  mkdirSync(logDir, { recursive: true });
  const logFile = join(logDir, `${new Date().toISOString().replace(/[:.]/g, "-")}.md`);
  writeFileSync(
    logFile,
    `# Crew chat ${new Date().toISOString()}\n\nMembers: ${options.captain}, ${members.map((key) => MEMBERS[key].name).join(", ")}\n\n`,
  );

  const rl = createInterface({ input: stdin, output: stdout });
  // Lines are buffered, so typing while a model answers (or piped input) is not lost.
  const lines = [];
  const waiting = [];
  let closed = false;
  rl.on("line", (text) => (waiting.length > 0 ? waiting.shift()(text) : lines.push(text)));
  rl.on("close", () => {
    closed = true;
    while (waiting.length > 0) waiting.shift()(null);
  });
  const nextLine = (prompt) => {
    stdout.write(prompt);
    if (lines.length > 0) return Promise.resolve(lines.shift());
    if (closed) return Promise.resolve(null);
    return new Promise((done) => waiting.push(done));
  };
  const cleanup = () => {
    rl.close();
    rmSync(cwd, { recursive: true, force: true });
  };

  console.log("Prüfe die Anmeldungen …");
  const ready = [];
  for (const key of members) {
    const state = await checkSignIn(key, cwd);
    if (state === "ok") {
      ready.push(key);
      console.log(`  ${MEMBERS[key].name}: angemeldet`);
    } else {
      console.log(`  ${MEMBERS[key].name}: ${SIGN_IN_HINT[key][state]}`);
    }
  }
  if (ready.length === 0) {
    console.log("Niemand aus der Crew ist erreichbar. Ende.");
    cleanup();
    exit(1);
  }

  if (!options.yes) {
    console.log(
      `\nDer Text dieses Gesprächs geht an ${ready.map((key) => `${MEMBERS[key].provider} (${MEMBERS[key].name})`).join(" und ")} und zählt gegen deine Abo-Limits.` +
        (ready.includes("claude") ? "\nClaude bekommt keine Werkzeuge und keine Dateien." : "") +
        (ready.includes("gpt")
          ? "\nGPT (Codex) kann nichts ändern, könnte aber Dateien lesen, die dein Windows-Konto lesen darf, und deren Inhalt an OpenAI schicken." +
            "\nBitte GPT im Test nicht nach Dateien auf deinem PC fragen. Nur Claude: --only claude"
          : ""),
    );
    const answer = ((await nextLine("Einverstanden? (ja/nein) ")) ?? "").trim().toLowerCase();
    if (!["ja", "j", "yes", "y"].includes(answer)) {
      cleanup();
      exit(0);
    }
  }

  console.log(
    `\nBord-Chat mit ${ready.map((key) => `@${MEMBERS[key].name.toLowerCase()}`).join(" und ")}. /weiter für eine weitere Runde, /ende zum Beenden.\n`,
  );
  const history = [];
  const record = (author, text) => {
    history.push({ author, text });
    appendFileSync(logFile, `**${author}:** ${text}\n\n`);
  };

  for (;;) {
    const typed = await nextLine(`${options.captain}> `);
    if (typed === null) break;
    const line = typed.trim();
    if (!line) continue;
    if (["/ende", "/quit", "/exit"].includes(line)) break;
    let queue;
    if (["/weiter", "/more"].includes(line)) {
      if (history.length === 0) continue;
      queue = [...ready];
    } else {
      record(options.captain, line);
      const addressed = mentioned(line, ready);
      queue = addressed.length > 0 ? addressed : [...ready];
    }

    let turns = 0;
    while (queue.length > 0 && turns < options.maxTurns) {
      const key = queue.shift();
      stdout.write(`  ${MEMBERS[key].name} schreibt …\r`);
      const started = Date.now();
      const reply = await ask(key, options, ready, history, cwd);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      turns += 1;
      if (reply.error) {
        console.log(`  [${MEMBERS[key].name}: keine Antwort (${reply.error})]`);
        appendFileSync(logFile, `_${MEMBERS[key].name}: no answer (${reply.error})_\n\n`);
        continue;
      }
      console.log(`\n${MEMBERS[key].name} (${seconds} s):\n${reply.text}\n`);
      record(MEMBERS[key].name, reply.text);
      for (const next of mentioned(reply.text, ready)) {
        if (next !== key && !queue.includes(next)) queue.push(next);
      }
    }
    if (queue.length > 0) {
      console.log(
        `  [Rundenlimit erreicht (${options.maxTurns}). /weiter, wenn die Crew weiterreden soll.]\n`,
      );
    }
  }

  cleanup();
  console.log(`\nGespräch gespeichert: ${logFile}`);
}

main().catch((error) => {
  console.error(error);
  exit(1);
});
