---
description: Run a thorough, source-heavy investigation on a topic and produce a durable research brief with inline citations.
args: <topic>
section: Research Workflows
topLevelCli: true
---
Run deep research for: $@

## Required Artifacts

Derive a short slug from the topic: lowercase, hyphenated, no filler words, at most 5 words.

Every run must leave these files on disk:
- `outputs/.plans/<slug>.md`
- `outputs/.drafts/<slug>-draft.md`
- `outputs/.drafts/<slug>-facts.jsonl`
- `outputs/.drafts/<slug>-cited.md`
- `outputs/<slug>.md` or `papers/<slug>.md`
- `outputs/<slug>.evidence.md` or `papers/<slug>.evidence.md`
- `outputs/<slug>.provenance.md` or `papers/<slug>.provenance.md`

Do not create placeholder drafts, final outputs, or provenance files before their stage. If any capability fails, continue in degraded mode and still write a blocked or partial final output and provenance sidecar. Never end with chat-only output or with only an explanation in chat. Use `Verification: BLOCKED` when verification could not be completed.

## Step 1: Plan

Create `outputs/.plans/<slug>.md` immediately. The plan must include:
- Key questions
- Evidence needed
- Scale decision
- Task ledger
- Verification log
- Decision log

When the topic asks for the latest or most recent period, find out which periods are published before you fix them in the plan: search for the newest filing or release of each company or body, and compare its date with today's date. A company's fiscal year can end in any month.

Make the scale decision before assigning owners in the plan. If the topic is a narrow "what is X" explainer, the plan must use lead-owned direct search tasks only; do not allocate researcher subagents in the task ledger.

After writing the plan, summarize it in a few lines and continue immediately in the same turn with the next tool call; never end a turn with a message that only announces what you will do next. Stop for confirmation only when the user explicitly asked to review the plan first; then ask `Proceed with this deep research plan? Reply "yes" to continue, or tell me what to change.`, and if they request changes, update `outputs/.plans/<slug>.md` before asking again.

## Step 2: Scale

A comparison of two or more subjects on several measures or periods is not narrow: use one researcher per subject.

Use direct search for:
- Single fact or narrow question, including "what is X" explainers
- Work you can answer with 3-10 tool calls

Direct search changes only who gathers the evidence. The `verifier` and `reviewer` still run for every comparison, survey, recommendation, and anything a reader may act on, such as investment, business, health, legal, or safety questions. Only a single fact or a "what is X" explainer may skip them. Write in the plan which of the two applies.

For "what is X" explainer topics, you MUST NOT spawn researcher subagents unless the user explicitly asks for comprehensive coverage, current landscape, benchmarks, or production deployment.
Do not inflate a simple explainer into a multi-agent survey.

Use subagents only when decomposition clearly helps:
- Direct comparison of 2-3 items: 2 `researcher` subagents
- Broad survey or multi-faceted topic: 3-4 `researcher` subagents
- Complex multi-domain research: 4-6 `researcher` subagents

## Step 3: Gather Evidence

Prefer abstracts, HTML pages, official docs, and paper metadata. Read full text only for the few papers the conclusions depend on.

If direct search was chosen:
- Skip researcher spawning entirely.
- Search and fetch sources yourself.
- Use multiple search terms/angles before drafting. Minimum: 3 distinct queries for direct-mode research, covering definition/history, mechanism/formula, and current usage/comparison when relevant.
- Record the exact search terms used in `outputs/.drafts/<slug>-research-direct.md`.
- Write notes to `outputs/.drafts/<slug>-research-direct.md`.
- Save each finding with `feynman_fact_save` to `outputs/.drafts/<slug>-facts.jsonl` right after you read its source.
- Continue to synthesis.

If subagents were chosen:
- Write a per-researcher brief first, such as `outputs/.plans/<slug>-T1.md`. Write what to find out, as questions. Do not state facts about the topic from memory in a plan or brief: a researcher may report your guess as a finding, or skip evidence against it.
- Keep `subagent` and `subagent_workflow` tool-call JSON small and valid.
- Do not place multi-paragraph instructions inside `subagent` or `subagent_workflow` JSON.
- Use only supported `subagent` / `subagent_workflow` keys. Do not add extra top-level keys such as `artifacts`; rare launch options belong inside `options`.
- For parallel evidence gathering, write a workflow script that returns `await runs.all(...)` to `outputs/.plans/<slug>-workflow.js` with the write tool. After the write succeeds, in a later tool call (not in parallel with the write), call `subagent_workflow` with `file: "./outputs/.plans/<slug>-workflow.js"`, `async: true`, and `options: { globalConcurrencyLimit: 4 }`. Each item needs a unique stable `key`, plus its `agent` and a short `task` that names the output path; items take no `output` field. Do not pass the script text inside the tool call.
- Read the ordered result array and record each child's `ok`, error, and returned output/artifact paths. Ordinary child failures are collected by `runs.all`; validation or infrastructure failure can still fail the workflow. Do not assume every output exists.
- Prefer broad guidance such as "use paper search and web search"; if a PDF parser or paper fetch fails, the researcher must continue from metadata, abstracts, and web sources and mark PDF parsing as blocked.

Example shape: `outputs/.plans/<slug>-workflow.js` contains

```js
return await runs.all([
  { key: "web", agent: "researcher", task: "Read outputs/.plans/<slug>-T1.md and write outputs/.drafts/<slug>-research-web.md. Save facts to outputs/.drafts/<slug>-facts.jsonl." },
  { key: "papers", agent: "researcher", task: "Read outputs/.plans/<slug>-T2.md and write outputs/.drafts/<slug>-research-papers.md. Save facts to outputs/.drafts/<slug>-facts.jsonl." },
]);
```

and the `subagent_workflow` call is:

```json
{ "file": "./outputs/.plans/<slug>-workflow.js", "async": true, "options": { "globalConcurrencyLimit": 4 } }
```

Continue independent work after launch, then consume completion results before synthesis. Relative output paths resolve against the workspace, so each child writes the path named in its task; verify each file on disk, and use the returned output reference for any that is missing. After evidence gathering, update the plan ledger and verification log. If research failed, record exactly what failed and proceed with a blocked or partial draft.

## Step 4: Draft

Write the report yourself. Do not delegate synthesis.

When the question compares subjects by figures, run `feynman_compare` first, with each measure that the question asks for, for every subject and full year, and with the year before the first one where a fact states it. Code writes the comparison table and the sentences that rank the subjects, and puts them into the draft. In the rest of the report, describe each subject by itself or repeat such a sentence word for word.

Write findings from the fact ledger `outputs/.drafts/<slug>-facts.jsonl`, and put the fact ID, such as `[F1a2b3c]`, after each claim in the same sentence. Save to `outputs/.drafts/<slug>-draft.md` without a Sources list; it is built from the ledger. After a number you work out, write the formula: "(our calculation from [F1a2b3c]: 11,685 ÷ 10,383 − 1)". Judge a subject with words such as "high" or "strong" only where the figures of both sides support it. Work out ratios that you compare, such as margins, on the same basis for each side.

Include:
- Executive summary
- Findings organized by question/theme
- Evidence-backed caveats and disagreements
- Open questions
- For each period and item the user asked for, the figure for exactly that period, or a statement of where you searched for it
- No invented sources, results, figures, benchmarks, images, charts, or tables

Before citation, sweep the draft:
- Every critical claim, number, figure, table, or benchmark must map to a source URL, research note, raw artifact path, or command/script output.
- Remove a claim when its source contradicts it, its full text does not contain it, or the source cannot be shown to exist. A detail that is only missing from the abstract is not grounds for removal; if a real source's full text cannot be opened, mark the claim as not checked.
- Keep supported figures exact.
- Run `feynman_fact_check` on the draft and fix what it lists.
- Do not change the draft file after this step; delivery compares against it.
- Mark inferences as inferences.

## Step 5: Cite

Only for a single fact or a "what is X" explainer:
- Do citation yourself.
- Verify reachable HTML/doc URLs with available fetch/search tools.
- Save a fact for each figure and main claim that has none, then write `outputs/.drafts/<slug>-cited.md` with a fact ID after each claim.
- Do not spawn the `verifier` subagent.

For everything else, whoever gathered the evidence or wrote the draft, run the `verifier` agent after the draft exists. This step is mandatory and must complete before any reviewer runs. Do not run the `verifier` and `reviewer` in the same parallel `subagent` call.

Use this shape:

```json
{
  "agent": "verifier",
  "async": true,
  "task": "Check every claim in outputs/.drafts/<slug>-draft.md against its source. The fact ledger is outputs/.drafts/<slug>-facts.jsonl; the research files outputs/.drafts/<slug>-research-*.md show where to look and are not evidence. Save a fact for each figure and main claim that has none. Remove a claim only under your removal rules, and list it in outputs/.drafts/<slug>-evidence.md. Write the complete document, with a fact ID after each claim, to outputs/.drafts/<slug>-cited.md, then run feynman_fact_check and feynman_citation_check as your instructions describe, and fix what they report.",
  "output": "outputs/.drafts/<slug>-cited.md",
  "timeoutMs": 3600000
}
```

A silent verifier is usually thinking, not stuck: a local model can take 30 minutes. Do not stop it before its time limit, and do not do its work yourself while it runs. If it ends without the cited file, start it once more. Wait for the verifier's completion result before review, not merely the async launch receipt. Verify on disk that `outputs/.drafts/<slug>-cited.md` exists. If it is missing, use the returned output reference to find the cited file and copy it there.

## Step 6: Review

Only for a single fact or a "what is X" explainer:
- Review the cited draft yourself.
- Write `outputs/.drafts/<slug>-verification.md` with FATAL / MAJOR / MINOR findings and the checks performed.
- Fix FATAL issues before delivery.
- Do not spawn the `reviewer` subagent.

For everything else, run the `reviewer` agent once `outputs/.drafts/<slug>-cited.md` exists. Your own review does not replace it: do not write `outputs/.drafts/<slug>-verification.md` yourself.

Use this shape:

```json
{
  "agent": "reviewer",
  "async": true,
  "task": "Verification pass on outputs/.drafts/<slug>-cited.md. Read the user's question at the end of outputs/.plans/<slug>.md and list any item, subject or period that the text leaves out. Read the fact ledger outputs/.drafts/<slug>-facts.jsonl and outputs/.drafts/<slug>-evidence.md first. Compare each claim with the quote and context of the fact it cites. Do not edit the artifact. Report sources that do not exist, claims their source contradicts, unsupported claims, claims weaker or stronger than their evidence, logical gaps, zombie sections, and conflicts between the summary and the cited sources, with quotes. Write the report to outputs/.drafts/<slug>-verification.md.",
  "output": "outputs/.drafts/<slug>-verification.md"
}
```

Consume the review completion result and locate its returned output before proceeding.

If the report lists research gaps, or a claim is about to be removed because no source was found, send one follow-up `researcher` before you change the text:

```json
{
  "agent": "researcher",
  "task": "Follow-up on outputs/.drafts/<slug>-verification.md: answer each question under Research gaps, and look for a source for each claim marked absent or not checked in outputs/.drafts/<slug>-evidence.md. Read outputs/.drafts/<slug>-research-*.md first for what was already searched. Save facts to outputs/.drafts/<slug>-facts.jsonl. Write what you found, and what you could not find with the searches you tried, to outputs/.drafts/<slug>-research-followup.md.",
  "output": "outputs/.drafts/<slug>-research-followup.md"
}
```

Wait for it, then use the new facts: correct citations, add missing opposing evidence, and remove only what it also could not find. Run one follow-up round at most; list the gaps that remain in Open Questions.

Reject a finding that removes or weakens a claim with a saved fact, unless the finding quotes the source against it or shows that the source does not exist. Before you remove a figure that its cited source does not contain, make sure the other listed sources on the subject were searched for it; if one states it, correct the citation. If the reviewer flags FATAL issues, fix them before delivery and run one more review pass. Note MAJOR issues in Open Questions. Accept MINOR issues.

When applying reviewer fixes, do not issue one giant `edit` tool call with many replacements. Use small localized edits only for 1-3 simple corrections. For section rewrites, table rewrites, or more than 3 substantive fixes, read the cited draft and write a corrected full file to `outputs/.drafts/<slug>-revised.md` instead.

The final candidate is `outputs/.drafts/<slug>-revised.md` if it exists; otherwise it is `outputs/.drafts/<slug>-cited.md`.

## Step 7: Deliver

Build the final file from the final candidate:
- `papers/<slug>.md` for paper-style drafts
- `outputs/<slug>.md` for everything else

Do not copy it by hand: run `feynman_fact_check` to write it:

```json
{ "path": "<final candidate>", "ledger": "outputs/.drafts/<slug>-facts.jsonl", "output": "outputs/<slug>.md" }
```

It writes the report with numbered citations and Sources, and `outputs/<slug>.evidence.md` with the quote behind each claim. It writes nothing while a figure has no matching fact. Fix the listed problems in the file with fact IDs, never in the finished report: save the missing fact, use the source's figure, or label a claim you cannot check with "(not checked against the full text)". For a number you worked out, write the facts and the formula, with the figures as the facts state them: "(our calculation from [F1a2b3c], [F4d5e6f]: 11,685 ÷ 10,383 − 1)"; the check repeats it. Do not edit the finished report or its evidence file; correct the file with fact IDs and build again. Do not write the finished report yourself to get around the check.

Then run `feynman_citation_check` on the finished report against the draft:

```json
{ "path": "outputs/<slug>.md", "baseline_path": "outputs/.drafts/<slug>-draft.md" }
```

Fix every title problem and missing URL. For each `notFound`, `deadUrls`, or `possiblyDifferentPaper` item, find the real source or remove the source and every claim that depends only on it. Restore every dropped figure unless the evidence file (or, in direct mode, your own check of the full source) shows it is contradicted or absent, or that the source does not exist; list the figures you leave out, with the reason, in the provenance file. For each item in `droppedSources` that the text still names and that exists, add it with its link under `## Also mentioned` in that file, so that no source is named without a link. Make corrections in the final candidate and build the report again. Use the `papers/` path for paper-style drafts.

Write provenance next to it as `<slug>.provenance.md`. Copy addresses from the report's Sources list; never write them from memory:

```markdown
# Provenance: [topic]

- **Date:** [date]
- **Rounds:** [number of research rounds]
- **Sources consulted:** [count and/or list]
- **Sources accepted:** [count and/or list]
- **Sources rejected:** [dead, unverifiable, or removed]
- **Verification:** [PASS / PASS WITH NOTES / BLOCKED]
- **Claims labelled as not checked:** [none, or each claim]
- **Figures dropped since the draft:** [none, or each figure with its reason]
- **Plan:** outputs/.plans/<slug>.md
- **Research files:** [files used]
```

Before responding, verify on disk that all required artifacts exist. If verification could not be completed, set `Verification: BLOCKED` or `PASS WITH NOTES` and list the missing checks.

Final response should be brief: link the final file, provenance file, and any blocked checks.
