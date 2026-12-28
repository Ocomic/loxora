# Crew chat spike

**Status:** Research tooling for [RFC-012](../../rfcs/RFC-012-crew-group-chat.md) (proposed). Not part of the product, not a decision.
**Decision Owner:** Ocomic

A group chat in the terminal between the captain, Claude, and GPT. It tests the connection that RFC-012 proposes before anything is built into `@loxora/app`: Loxora starts the providers' own command line programs, Claude Code (`claude`) and Codex (`codex`), and the captain signs in to them with their own subscription. The script never reads, stores, or forwards sign-in data.

What the spike should answer:

- Do both programs answer reliably when started this way on Windows, and how long does one answer take?
- Do the models hold a conversation with each other and the captain that is worth having (taking turns, addressing each other, disagreeing, asking the captain)?
- Is the round limit (by default four model messages per captain message) the right size?
- How much of the subscription limits does a normal conversation use?

## What leaves the computer

The text of the conversation, sent to Anthropic by Claude Code and to OpenAI by Codex, each time a model answers. Both run in an empty temporary folder that is deleted at the end.

- **Claude Code** runs with `--tools ""`: no tools at all, so nothing but the conversation leaves the computer.
- **Codex** has no switch to turn its tools off. Its read-only sandbox blocks changes, but a shell command it decides to run can still **read** files that the Windows account can read (also outside the temporary folder), and their content would then go to OpenAI. The instructions tell the model it has no tools; that is a request, not a boundary. So: do not ask GPT about files on the computer during the test, or use `--only claude`. An enforced boundary for Codex is a requirement before the connection goes into the app (RFC-012 section 4).

The script asks for consent before the first message and names this difference. Starting it is the captain's own decision (C3, data leaving the machine).

## Running it on Windows

Once, in a PowerShell window:

1. Claude Code: install it as described at <https://code.claude.com/docs>, then type `claude`, sign in with the Claude subscription, and leave with `/exit`.
2. Codex: `npm install -g @openai/codex`, then `codex login` and choose "Sign in with ChatGPT".

Then, in a PowerShell window in the repository folder (`F:\Programme\Git\loxora`), with no Loxora server needed:

```powershell
node docs/research/crew-chat/talk.mjs --captain Oliver
```

In the chat, `@claude` or `@gpt` addresses one member; without a mention both answer in turn. `/weiter` gives the crew one more round, `/ende` ends the chat. `--only claude` or `--only gpt` invites only one member, `--help` lists all options.

Each conversation is saved as Markdown in `var/crew-chat/` (ignored by Git).

## How it works

- Every answer is a fresh call of the program with the whole conversation so far (up to about 16,000 characters) and short instructions: who is in the chat, write only your own message, address others with `@name`, ask the captain for decisions.
- A model that mentions another member hands the turn to it. After the round limit the crew waits for the captain.
- Claude Code: `claude -p --output-format json --tools "" --no-session-persistence --strict-mcp-config`, prompt on standard input. Not `--bare`, because bare mode reads only API keys and never the subscription sign-in.
- Codex: `codex exec --skip-git-repo-check --ephemeral --sandbox read-only --color never -o last-message.txt -`, prompt on standard input.

Checked in a Linux container with stand-in programs only (no sign-in possible there): the turn order, the round limit, the transcript, and the arguments. Not yet checked: real answers, and passing `--tools ""` through the Windows shell.
