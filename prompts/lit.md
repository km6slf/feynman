---
description: Run a literature review on a topic, lab, PI, or author using paper search and primary-source synthesis.
args: <topic-or-lab-or-author>
section: Research Workflows
topLevelCli: true
---
Investigate the following topic, lab, PI, or author as a literature review: $@

Derive a short slug from the topic (lowercase, hyphens, no filler words, ≤5 words). Use this slug for all files in this run.

## Workflow

1. **Plan** — Outline the scope: key questions, source types to search (papers, web, repos), time period, expected sections, and a small task ledger plus verification log. When the input appears to name a lab, PI, author, institution lab page, or author profile, run the review as a publication-corpus review: find the lab/author identity first, collect the reachable publication list, then map the research trajectory across that corpus. Write the plan to `outputs/.plans/<slug>.md`. Briefly summarize the plan to the user and continue immediately in the same turn with the next tool call; never end a turn with a message that only announces what you will do next. Do not ask for confirmation or wait for a proceed response unless the user explicitly requested plan review.
   - When updating the plan ledger later, keep edits small and valid. If an `edit` tool call fails with a JSON parse error or the replacement would require embedding a large markdown block, rewrite the full corrected plan file with the file-writing tool instead, then continue to final artifact/provenance verification.
2. **Gather** — Use the `researcher` subagent when the sweep is wide enough to benefit from delegated paper triage before synthesis. Write what to find out, as questions. Do not state facts about the topic from memory in a plan or brief: a researcher may report your guess as a finding, or skip evidence against it. For narrow topics, search directly. Researcher outputs go to `outputs/.drafts/<slug>-research-*.md`. For publication-corpus reviews, the lead agent owns identity resolution and writes `notes/<slug>-publications.md` with reachable titles, years, venues, URLs/DOIs, and gaps before delegating trajectory synthesis. Prefer lab publication pages, author profiles, arXiv/OpenReview/Semantic Scholar pages, and paper search results that expose stable source URLs. Do not silently skip assigned questions; mark them `done`, `blocked`, or `superseded`.
   - For parallel researchers, write a workflow script that returns `await runs.all([...])` to `outputs/.plans/<slug>-workflow.js` with the write tool. After the write succeeds, in a later tool call (not in parallel with the write), run `subagent_workflow` with `{ "file": "./outputs/.plans/<slug>-workflow.js", "async": true, "options": { "globalConcurrencyLimit": 4 } }`. Each item has a unique `key`, an `agent`, and a short `task` naming its output path; items take no `output` field. Only `runs.all` is available; there is no `parallel()`.

     ```js
     return await runs.all([
       { key: "foundations", agent: "researcher", task: "Read outputs/.plans/<slug>.md and write outputs/.drafts/<slug>-research-foundations.md. Save facts to outputs/.drafts/<slug>-facts.jsonl." },
       { key: "recent", agent: "researcher", task: "Read outputs/.plans/<slug>.md and write outputs/.drafts/<slug>-research-recent.md. Save facts to outputs/.drafts/<slug>-facts.jsonl." },
     ]);
     ```
3. **Synthesize** — Separate consensus, disagreements, and open questions. For publication-corpus reviews, also identify 3-5 research trajectories and the 3-5 papers that most changed the corpus direction; rank them by contrastive originality, methodology strength, and relationship to prior art rather than by author prestige alone. When useful, propose concrete next experiments or follow-up reading. Use Mermaid diagrams for taxonomies, method pipelines, or lab trajectory maps when the structure is source-supported and changes the reader's research decision. Keep the output to research evidence, source coverage, and next research decisions; do not create non-research operational artifacts from a literature review run. Write findings from the fact ledger `outputs/.drafts/<slug>-facts.jsonl`, and put the fact ID, such as `[F1a2b3c]`, after each claim in the same sentence. If you gathered sources yourself, save the facts with `feynman_fact_save` first. Save the draft to `outputs/.drafts/<slug>-draft.md` without a Sources list; it is built from the ledger. Run `feynman_fact_check` on the draft and fix what it lists. Do not change this file afterwards; later steps compare against it.
4. **Cite** — Spawn the `verifier` agent to check every claim against its source. Use this task text as written, with the slug filled in; do not add your own rules about what to remove or soften:

   ```json
   {
     "agent": "verifier",
     "task": "Check every claim in outputs/.drafts/<slug>-draft.md against its source. The fact ledger is outputs/.drafts/<slug>-facts.jsonl; the research files outputs/.drafts/<slug>-research-*.md show where to look and are not evidence. Save a fact for each figure and main claim that has none. Remove a claim only under your removal rules, and list it in outputs/.drafts/<slug>-evidence.md. Write the complete document, with a fact ID after each claim, to outputs/.drafts/<slug>-cited.md, then run feynman_fact_check and feynman_citation_check as your instructions describe, and fix what they report.",
     "output": "outputs/.drafts/<slug>-cited.md",
     "timeoutMs": 3600000
   }
   ```
   A silent verifier is usually thinking, not stuck: a local model can take 30 minutes. Do not stop it before its time limit, and do not do its work yourself while it runs. If it ends without the cited file, start it once more.

5. **Verify** — After the verifier has finished, spawn the `reviewer` agent. Use this task text as written, with the slug filled in:

   ```json
   {
     "agent": "reviewer",
     "task": "Verification pass on outputs/.drafts/<slug>-cited.md. Read the user's question at the end of outputs/.plans/<slug>.md, when it is there, and list any item, subject or period that the text leaves out. Read the fact ledger outputs/.drafts/<slug>-facts.jsonl and outputs/.drafts/<slug>-evidence.md first. Compare each claim with the quote and context of the fact it cites. Do not edit the artifact. Report sources that do not exist, claims their source contradicts, unsupported claims, claims weaker or stronger than their evidence, logical gaps, zombie sections, and conflicts between the summary and the cited sources, with quotes. Write the report to outputs/.drafts/<slug>-verification.md.",
     "output": "outputs/.drafts/<slug>-verification.md"
   }
   ```

   If the report lists research gaps, or a claim is about to be removed because no source was found, send one follow-up `researcher` before you change the text:

   ```json
   {
     "agent": "researcher",
     "task": "Follow-up on outputs/.drafts/<slug>-verification.md: answer each question under Research gaps, and look for a source for each claim marked absent or not checked in outputs/.drafts/<slug>-evidence.md. Read outputs/.drafts/<slug>-research-*.md first for what was already searched. Save facts to outputs/.drafts/<slug>-facts.jsonl. Write what you found, and what you could not find with the searches you tried, to outputs/.drafts/<slug>-research-followup.md.",
     "output": "outputs/.drafts/<slug>-research-followup.md"
   }
   ```

   Wait for it, then use the new facts: correct citations, add missing opposing evidence, and remove only what it also could not find. Run one follow-up round at most; list the gaps that remain in Open Questions.

   Apply the fixes yourself in `outputs/.drafts/<slug>-cited.md`, keeping the fact IDs. Reject a finding that removes or weakens a claim with a saved fact, unless the finding quotes the source against it or shows that the source does not exist. Before you remove a figure that its cited source does not contain, make sure the other listed sources on the subject were searched for it; if one states it, correct the citation. Fix FATAL issues before delivering. Note MAJOR issues in Open Questions. If FATAL issues were found, run one more verification pass after the fixes.
6. **Deliver** — The final literature review is `outputs/<slug>.md`; run `feynman_fact_check` to write it:

   ```json
   { "path": "outputs/.drafts/<slug>-cited.md", "ledger": "outputs/.drafts/<slug>-facts.jsonl", "output": "outputs/<slug>.md" }
   ```

   It writes the report with numbered citations and Sources, and `outputs/<slug>.evidence.md` with the quote behind each claim. It writes nothing while a figure has no matching fact. Fix the listed problems in the file with fact IDs, never in the finished report: save the missing fact, use the source's figure, or label a claim you cannot check with "(not checked against the full text)". For a number you worked out, write the facts and the formula, with the figures as the facts state them: "(our calculation from [F1a2b3c], [F4d5e6f]: 11,685 ÷ 10,383 − 1)"; the check repeats it. Do not edit the finished report or its evidence file; correct the file with fact IDs and build again. Do not write the finished report yourself to get around the check.

   Then run `feynman_citation_check` on the finished report against the draft:

   ```json
   { "path": "outputs/<slug>.md", "baseline_path": "outputs/.drafts/<slug>-draft.md" }
   ```

   Fix every title problem and missing URL. For each `notFound`, `deadUrls`, or `possiblyDifferentPaper` item, find the real source or remove the source and every claim that depends only on it. Restore every dropped figure unless `outputs/.drafts/<slug>-evidence.md` marks it `contradicted`, `absent`, or `no such source`; list the figures you leave out, with the reason, in the provenance file. For each item in `droppedSources` that the text still names and that exists, add it with its link under `## Also mentioned` in that file, so that no source is named without a link. Make corrections in the cited file and build the report again.

   Write a provenance record alongside it as `outputs/<slug>.provenance.md` listing: date, sources consulted vs. accepted vs. rejected, verification status, and intermediate research files used. Copy addresses from the report's Sources list, never from memory; for publication-corpus reviews, include the publication-log path and unresolved corpus gaps. Before you stop, verify on disk that both files exist; do not stop at an intermediate cited draft alone.
