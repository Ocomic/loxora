# RFC-012 — Crew Group Chat: the Captain, Claude, and GPT in One Conversation

**Status:** Proposed
**Version:** 0.1
**Last Updated:** December 28, 2026
**Decision Owner:** Ocomic
**Change class:** C2 (multi-agent orchestration, a schema change for channel members, new external integrations, new HTTP routes), with C3 parts that only the decision owner decides (section 9)

## Purpose

The decision owner's goal (December 28, 2026): Loxora should reach the point where the captain, a Claude model, and a GPT model talk with each other. This RFC is the multi-agent RFC that RFC-011 Amendment 2 and ADR-007 (section 4 and Amendment 1) require before anyone other than the captain and Xora writes in a chat. It deliberately covers only **conversation**: two cloud models as crew members in a task channel, without tools, without files, and without running Missions.

It authorizes no code. A milestone document follows after acceptance (section 11). A research script for the connection exists already (section 10).

## Context

- **The bridge is a chat** (RFC-011 Amendment 2, ADR-007, Milestone 15): ship channel, project channels, task channels (`topic`), the direct chat with Xora, threads, mentions, message links. A message already has an author actor id; ADR-007 Amendment 1 says the data model fits several agents and that only the Core rule "only the captain and Xora write" has to change.
- **Requirements recorded in ADR-007 Amendment 1** for this RFC: agents as channel members, adding and removing them, `@` mentions that wake an agent, models talking with each other in one thread while the captain follows and can step in, and every decision an agent needs from the captain in the decisions channel.
- **Milestone 16 delivery 3** plans a cloud proof of concept for **Xora** with API keys (`LOXORA_XORA_PROVIDER`, `LOXORA_XORA_API_KEY`). That replaces the model behind Xora; it does not add crew members. Its adapters can be reused (section 5).
- **Project review November 2026** (PR #57, not a decision): E3 recommends Loxora's own agent loop for crew that does work, with existing coding agents as a later adapter; E4 recommends cloud models after consent for work, with Xora local. This RFC does not decide E3 or E4, because its crew does no work.
- **What the decision owner has** (December 28, 2026): a Claude subscription and a ChatGPT subscription (about 20 US dollars each), no API keys.

## Terms of the providers (checked December 28, 2026)

Not legal advice; the decision owner checks before relying on it.

- **Anthropic.** The Claude Code [legal and compliance page](https://code.claude.com/docs/en/legal-and-compliance) says sign-in with a subscription (OAuth) is meant for "ordinary use of Claude Code and other native Anthropic applications". Developers of products must not offer Claude.ai login in their own applications, must not route requests through subscription credentials on behalf of their users, and must not collect, store, or intermediate Claude.ai credentials or session tokens. The same page says this does not prevent an end user from signing in to the **unmodified Claude Code binary** with their own subscription, also where another platform runs Claude Code. Advertised plan limits assume ordinary, individual use of Claude Code and the Agent SDK. Consequence: Loxora may start the unmodified `claude` program that the person installed and signed in to themselves; Loxora must never touch the sign-in. Bare mode (`--bare`) reads only API keys, so it is not usable with a subscription.
- **OpenAI.** The Codex README recommends signing in with the ChatGPT account to use Codex as part of a Plus or Pro plan, and `codex exec` uses the saved sign-in. No statement was found on another program starting `codex exec` for its user; OpenAI's developer documentation could not be reached from the environment where this RFC was written. Consequence: the same pattern as for Claude Code is likely fine for personal use, but is unconfirmed and must be checked by the decision owner.
- **API keys** (Anthropic Console, OpenAI Platform) are billed separately per use and are the documented way for products. They are not planned for now (section 9).

## Decisions proposed

### 1. Crew members

- A **crew member** is an agent actor (`agent:<name>`, RFC-002 actor rules) with a display name, an avatar, and a **connection**. The first two are `agent:claude` ("Claude") and `agent:gpt` ("GPT").
- Crew members are configured per person in the app settings file (`crew` entry: name, connection kind, optional model id). No secrets in the settings file (RFC-011 section 3, ADR-008).
- Xora stays first officer and is not a crew member in this RFC. She keeps answering when mentioned, as today.

### 2. Where the crew talks

- Only in **task channels** (`topic`, ADR-007 Amendment 1). The captain creates a task channel and chooses its members, or adds and removes them later. The ship channel, project channels, and Mission threads stay as they are.
- Channel membership is stored with the channel, in the logbook (ADR-007 section 1: channels belong to the ship). This is a schema change and gets an amendment to ADR-007 in the milestone.
- The Core rule of ADR-007 section 4 becomes: the captain, Xora, and **members of that channel** write. A crew member writes nowhere else.

### 3. Who answers when

- A captain message that mentions members (`@claude`, `@gpt`) is answered by those members. A message without a mention is answered by every member in turn, in channel order; each sees the answers before it.
- A crew message that mentions another member hands the turn to that member.
- **Round limit:** at most four crew messages per captain message (the captain can set 1 to 8 per channel). Then the crew waits. "Continue" gives one more round, "Stop" ends the current one at once. This keeps conversations between models from running on and using up subscription limits.
- A crew member never answers its own message and never answers when the captain has paused the channel.

### 4. What a crew member sees and may do

- Each answer is one call with the channel thread so far (author names, text, limited to about 16,000 characters, oldest left out first) and short instructions: who is in the chat, write only your own message, address others with `@name`, ask the captain for decisions.
- **No tools, no files, no project content, no Missions.** This must be **enforced by the connection**, not only asked for in the instructions. Claude Code enforces it with `--tools ""` (no tools at all). Codex's `--sandbox read-only` does not: it blocks writes, but shell commands can still read files the account can read, outside the working folder too. So the `codex` connection goes into the app only with an enforced no-tools or no-read boundary (a Codex setting that removes the shell, or OS-level isolation), or GPT waits until such a boundary exists. The spike (section 10) states this gap in its consent question. Crew that does work needs the executor RFC (review E3) with its sandbox requirements.
- A crew message that asks the captain for a decision (it mentions the captain) appears in the decisions channel until the captain has read it, as ADR-007 Amendment 1 already does for Xora.

### 5. Connections

A connection is a capability behind one interface (`CrewConnection`: send a transcript, get one message or an error). Models stay replaceable (AGENTS.md core rules).

| Connection | How | Who pays | Status in this RFC |
|---|---|---|---|
| `claude-code` | the unmodified `claude` program, signed in by the person, started as `claude -p --output-format json --tools "" --no-session-persistence --strict-mcp-config` with the prompt on standard input | the person's Claude subscription | first |
| `codex` | the unmodified `codex` program, signed in by the person, started as `codex exec --skip-git-repo-check --ephemeral --sandbox read-only -o <file> -` | the person's ChatGPT subscription | first, after the decision owner's check (section 9) and only with an enforced no-tools boundary (section 4) |
| `anthropic-api`, `openai-api` | the adapters of Milestone 16 delivery 3, with keys from environment variables | the key owner, per use | not planned (decision owner, December 28, 2026); stays possible behind the same interface |

- Loxora never reads, stores, or forwards sign-in data. It checks readiness only with the programs' own status commands (`claude auth status`, `codex login status`) and otherwise tells the person in plain words how to sign in.
- Loxora does not install either program.

### 6. Consent and visibility

- Before a crew member's first answer, a consent card says what leaves the computer (the text of this channel), to whom (Anthropic or OpenAI), and that it counts against the person's plan. Consent is stored per person and member and can be withdrawn in the details panel.
- Each crew message shows its author, avatar, and connection ("Claude · über dein Claude-Abo"). While a member writes, the channel shows "Claude schreibt …". Errors are shown as plain messages in the channel ("Claude Code ist nicht angemeldet …"), never as model text.

### 7. Storage and export

Crew messages are ordinary chat messages (ADR-007): stored in the logbook, exported, and deleted like the captain's and Xora's. Membership is part of the task channel in the export. No new storage beyond membership.

### 8. Out of scope

Tools and file access for crew, Missions run by crew, crew in project channels or Mission threads, Xora moderating or summarizing a crew conversation, more than two cloud crew members, local models as crew, voice, storing API keys, a team server, and paid features.

## 9. Decisions only the decision owner makes (C3)

1. **Data leaving the machine** to Anthropic and OpenAI for crew conversations, after consent per member (section 6).
2. **Connection through subscriptions:** whether Loxora may start Claude Code and Codex signed in with the decision owner's own subscriptions, after checking both providers' terms. **Decided by the decision owner on December 28, 2026: connect through the subscriptions (Claude Code and Codex); no API-key connection is planned.** Whether API keys are needed once other people use Loxora is decided again then.
3. **Cost:** subscriptions cost nothing extra but have limits; API keys cost per use. The round limit (section 3) is the only spend control in this RFC.

## 10. Validation

- **Spike before the milestone:** [`docs/research/crew-chat/`](../research/crew-chat/README.md) is a terminal group chat that uses exactly the connections of section 5 and the turn rules of section 3. The decision owner runs it on Windows and records: whether both programs answer, the time per answer, whether the conversation is useful, whether the round limit fits, and how much of the plan limits a conversation uses.
- The milestone's tests use local fakes of both programs; no test calls a provider.

## 11. Milestone after acceptance

One milestone document (Milestone 17, "Crew in the bridge chat"), in two deliveries:

1. Core and storage: channel membership (ADR-007 amendment, migration, export), the changed writer rule, the turn and round rules as a Core service with fakes.
2. App: the two subscription connections, readiness checks, consent cards, members in the task channel dialog, "schreibt …", Continue and Stop, the details panel; Playwright click tests in German and English; Windows check by the decision owner.

API-key connections are not part of this milestone (section 9).

## Alternatives considered

- **API keys.** Clean and documented for products, but costs extra and the decision owner has none. Not planned (decision owner, December 28, 2026); the interface keeps it possible.
- **Driving the chat websites (browser automation).** Against both providers' terms and fragile. Rejected.
- **Xora relays between the models.** A small local model as go-between would distort and slow the conversation. Rejected for now; Xora as moderator may come later.
- **A shared session in one coding tool** (for example Claude Code calling Codex). Ties Loxora to one vendor's tool and hides the conversation from the bridge. Rejected.
- **Crew in project channels right away.** Mixes conversation with Missions before crew can do work. Deferred to the executor RFC.

## Open questions

1. Should crew members have their own direct chats, as Xora does?
2. How does a crew member see earlier conversations in other channels, if at all?
3. Does the round limit need a daily budget per member as well?
4. With several people on one ship (ADR-007 open question 2): whose subscription answers in a shared channel?
