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
- `outputs/.drafts/<slug>-cited.md`
- `outputs/<slug>.md` or `papers/<slug>.md`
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

Make the scale decision before assigning owners in the plan. If the topic is a narrow "what is X" explainer, the plan must use lead-owned direct search tasks only; do not allocate researcher subagents in the task ledger.

After writing the plan, summarize it in a few lines and continue immediately in the same turn with the next tool call; never end a turn with a message that only announces what you will do next. Stop for confirmation only when the user explicitly asked to review the plan first; then ask `Proceed with this deep research plan? Reply "yes" to continue, or tell me what to change.`, and if they request changes, update `outputs/.plans/<slug>.md` before asking again.

## Step 2: Scale

Use direct search for:
- Single fact or narrow question, including "what is X" explainers
- Work you can answer with 3-10 tool calls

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
- Continue to synthesis.

If subagents were chosen:
- Write a per-researcher brief first, such as `outputs/.plans/<slug>-T1.md`.
- Keep `subagent` and `subagent_workflow` tool-call JSON small and valid.
- Do not place multi-paragraph instructions inside `subagent` or `subagent_workflow` JSON.
- Use only supported `subagent` / `subagent_workflow` keys. Do not add extra top-level keys such as `artifacts`; rare launch options belong inside `options`.
- For parallel evidence gathering, write a workflow script that returns `await runs.all(...)` to `outputs/.plans/<slug>-workflow.js` with the write tool. After the write succeeds, in a later tool call (not in parallel with the write), call `subagent_workflow` with `file: "./outputs/.plans/<slug>-workflow.js"`, `async: true`, and `options: { globalConcurrencyLimit: 4 }`. Each item needs a unique stable `key`, plus its `agent` and a short `task` that names the output path; items take no `output` field. Do not pass the script text inside the tool call.
- Read the ordered result array and record each child's `ok`, error, and returned output/artifact paths. Ordinary child failures are collected by `runs.all`; validation or infrastructure failure can still fail the workflow. Do not assume every output exists.
- Prefer broad guidance such as "use paper search and web search"; if a PDF parser or paper fetch fails, the researcher must continue from metadata, abstracts, and web sources and mark PDF parsing as blocked.

Example shape: `outputs/.plans/<slug>-workflow.js` contains

```js
return await runs.all([
  { key: "web", agent: "researcher", task: "Read outputs/.plans/<slug>-T1.md and write outputs/.drafts/<slug>-research-web.md." },
  { key: "papers", agent: "researcher", task: "Read outputs/.plans/<slug>-T2.md and write outputs/.drafts/<slug>-research-papers.md." },
]);
```

and the `subagent_workflow` call is:

```json
{ "file": "./outputs/.plans/<slug>-workflow.js", "async": true, "options": { "globalConcurrencyLimit": 4 } }
```

Continue independent work after launch, then consume completion results before synthesis. Relative output paths resolve against the workspace, so each child writes the path named in its task; verify each file on disk, and use the returned output reference for any that is missing. After evidence gathering, update the plan ledger and verification log. If research failed, record exactly what failed and proceed with a blocked or partial draft.

## Step 4: Draft

Write the report yourself. Do not delegate synthesis.

Save to `outputs/.drafts/<slug>-draft.md`.

Include:
- Executive summary
- Findings organized by question/theme
- Evidence-backed caveats and disagreements
- Open questions
- No invented sources, results, figures, benchmarks, images, charts, or tables

Before citation, sweep the draft:
- Every critical claim, number, figure, table, or benchmark must map to a source URL, research note, raw artifact path, or command/script output.
- Remove a claim when its source contradicts it, its full text does not contain it, or the source cannot be shown to exist. A detail that is only missing from the abstract is not grounds for removal; if a real source's full text cannot be opened, mark the claim as not checked.
- Keep supported figures exact.
- Give each paper in Sources its full official title and URL.
- Do not change the draft file after this step; delivery compares against it.
- Mark inferences as inferences.

## Step 5: Cite

If direct search/no researcher subagents was chosen:
- Do citation yourself.
- Verify reachable HTML/doc URLs with available fetch/search tools.
- Copy or rewrite `outputs/.drafts/<slug>-draft.md` to `outputs/.drafts/<slug>-cited.md` with inline citations and a Sources section.
- Do not spawn the `verifier` subagent for simple direct-search runs.

If researcher subagents were used, run the `verifier` agent after the draft exists. This step is mandatory and must complete before any reviewer runs. Do not run the `verifier` and `reviewer` in the same parallel `subagent` call.

Use this shape:

```json
{
  "agent": "verifier",
  "async": true,
  "task": "Add inline citations to outputs/.drafts/<slug>-draft.md, using the research files outputs/.drafts/<slug>-research-*.md as source material. Record an exact quote for each checked claim in outputs/.drafts/<slug>-evidence.md. Remove a claim only under your removal rules. Write the complete cited document to outputs/.drafts/<slug>-cited.md, then run feynman_citation_check on it with baseline_path outputs/.drafts/<slug>-draft.md and evidence_path outputs/.drafts/<slug>-evidence.md, and fix what it reports.",
  "output": "outputs/.drafts/<slug>-cited.md"
}
```

Wait for the verifier's completion result before review, not merely the async launch receipt. Verify on disk that `outputs/.drafts/<slug>-cited.md` exists. If it is missing, use the returned output reference to find the cited file and copy it there.

## Step 6: Review

If direct search/no researcher subagents was chosen:
- Review the cited draft yourself.
- Write `outputs/.drafts/<slug>-verification.md` with FATAL / MAJOR / MINOR findings and the checks performed.
- Fix FATAL issues before delivery.
- Do not spawn the `reviewer` subagent for simple direct-search runs.

If researcher subagents were used, only after `outputs/.drafts/<slug>-cited.md` exists, run the `reviewer` agent against it.

Use this shape:

```json
{
  "agent": "reviewer",
  "async": true,
  "task": "Verification pass on outputs/.drafts/<slug>-cited.md. Read outputs/.drafts/<slug>-evidence.md first. Do not edit the artifact. Report sources that do not exist, claims their source contradicts, unsupported claims, claims weaker than their evidence, logical gaps, zombie sections, and conflicts between the summary and the cited sources, with quotes. Write the report to outputs/.drafts/<slug>-verification.md.",
  "output": "outputs/.drafts/<slug>-verification.md"
}
```

Consume the review completion result and locate its returned output before proceeding. Reject a finding that removes or weakens a claim the evidence file marks `supported`, unless the finding quotes the source against it or shows that the source does not exist. Before you remove a figure that its cited source does not contain, make sure the other listed sources on the subject were searched for it; if one states it, correct the citation. If the reviewer flags FATAL issues, fix them before delivery and run one more review pass. Note MAJOR issues in Open Questions. Accept MINOR issues.

When applying reviewer fixes, do not issue one giant `edit` tool call with many replacements. Use small localized edits only for 1-3 simple corrections. For section rewrites, table rewrites, or more than 3 substantive fixes, read the cited draft and write a corrected full file to `outputs/.drafts/<slug>-revised.md` instead.

The final candidate is `outputs/.drafts/<slug>-revised.md` if it exists; otherwise it is `outputs/.drafts/<slug>-cited.md`.

## Step 7: Deliver

Copy the final candidate to:
- `papers/<slug>.md` for paper-style drafts
- `outputs/<slug>.md` for everything else

Then run `feynman_citation_check` on the final file against the draft:

```json
{ "path": "outputs/<slug>.md", "baseline_path": "outputs/.drafts/<slug>-draft.md" }
```

Fix every title problem and missing URL. For each `notFound`, `deadUrls`, or `possiblyDifferentPaper` item, find the real source or remove the source and every claim that depends only on it. When an evidence file exists, pass it as `evidence_path` and check each `uncheckedFigures` item against its source. Restore every dropped figure unless the evidence file (or, in direct mode, your own check of the full source) shows it is contradicted or absent, or that the source does not exist; list the figures you leave out, with the reason, in the provenance file. Run the check again after fixing. Use the `papers/` path for paper-style drafts.

Write provenance next to it as `<slug>.provenance.md`:

```markdown
# Provenance: [topic]

- **Date:** [date]
- **Rounds:** [number of research rounds]
- **Sources consulted:** [count and/or list]
- **Sources accepted:** [count and/or list]
- **Sources rejected:** [dead, unverifiable, or removed]
- **Verification:** [PASS / PASS WITH NOTES / BLOCKED]
- **Figures dropped since the draft:** [none, or each figure with its reason]
- **Plan:** outputs/.plans/<slug>.md
- **Research files:** [files used]
```

Before responding, verify on disk that all required artifacts exist. If verification could not be completed, set `Verification: BLOCKED` or `PASS WITH NOTES` and list the missing checks.

Final response should be brief: link the final file, provenance file, and any blocked checks.
