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
2. **Gather** — Use the `researcher` subagent when the sweep is wide enough to benefit from delegated paper triage before synthesis. For narrow topics, search directly. Researcher outputs go to `outputs/.drafts/<slug>-research-*.md`. For publication-corpus reviews, the lead agent owns identity resolution and writes `notes/<slug>-publications.md` with reachable titles, years, venues, URLs/DOIs, and gaps before delegating trajectory synthesis. Prefer lab publication pages, author profiles, arXiv/OpenReview/Semantic Scholar pages, and paper search results that expose stable source URLs. Do not silently skip assigned questions; mark them `done`, `blocked`, or `superseded`.
   - For parallel researchers, write a workflow script that returns `await runs.all([...])` to `outputs/.plans/<slug>-workflow.js` with the write tool. After the write succeeds, in a later tool call (not in parallel with the write), run `subagent_workflow` with `{ "file": "./outputs/.plans/<slug>-workflow.js", "async": true, "options": { "globalConcurrencyLimit": 4 } }`. Each item has a unique `key`, an `agent`, and a short `task` naming its output path; items take no `output` field. Only `runs.all` is available; there is no `parallel()`.

     ```js
     return await runs.all([
       { key: "foundations", agent: "researcher", task: "Read outputs/.plans/<slug>.md and write outputs/.drafts/<slug>-research-foundations.md." },
       { key: "recent", agent: "researcher", task: "Read outputs/.plans/<slug>.md and write outputs/.drafts/<slug>-research-recent.md." },
     ]);
     ```
3. **Synthesize** — Separate consensus, disagreements, and open questions. For publication-corpus reviews, also identify 3-5 research trajectories and the 3-5 papers that most changed the corpus direction; rank them by contrastive originality, methodology strength, and relationship to prior art rather than by author prestige alone. When useful, propose concrete next experiments or follow-up reading. Use Mermaid diagrams for taxonomies, method pipelines, or lab trajectory maps when the structure is source-supported and changes the reader's research decision. Keep the output to research evidence, source coverage, and next research decisions; do not create non-research operational artifacts from a literature review run. Save the draft to `outputs/.drafts/<slug>-draft.md`, with a numbered Sources list that gives each paper's full official title and URL. Do not change this file afterwards; later steps compare against it.
4. **Cite** — Spawn the `verifier` agent to add inline citations and verify every source URL in the draft. Use this task text as written, with the slug filled in; do not add your own rules about what to remove or soften:

   ```json
   {
     "agent": "verifier",
     "task": "Add inline citations to outputs/.drafts/<slug>-draft.md, using the research files outputs/.drafts/<slug>-research-*.md as source material. Record an exact quote for each checked claim in outputs/.drafts/<slug>-evidence.md. Remove a claim only under your removal rules. Write the complete cited document to outputs/.drafts/<slug>-cited.md, then run feynman_citation_check on it with baseline_path outputs/.drafts/<slug>-draft.md and evidence_path outputs/.drafts/<slug>-evidence.md, and fix what it reports.",
     "output": "outputs/.drafts/<slug>-cited.md"
   }
   ```
5. **Verify** — After the verifier has finished, spawn the `reviewer` agent. Use this task text as written, with the slug filled in:

   ```json
   {
     "agent": "reviewer",
     "task": "Verification pass on outputs/.drafts/<slug>-cited.md. Read outputs/.drafts/<slug>-evidence.md first. Do not edit the artifact. Report sources that do not exist, claims their source contradicts, unsupported claims, claims weaker than their evidence, logical gaps, zombie sections, and conflicts between the summary and the cited sources, with quotes. Write the report to outputs/.drafts/<slug>-verification.md.",
     "output": "outputs/.drafts/<slug>-verification.md"
   }
   ```

   Apply the fixes yourself. Reject a finding that removes or weakens a claim the evidence file marks `supported`, unless the finding quotes the source against it or shows that the source does not exist. Before you remove a figure that its cited source does not contain, make sure the other listed sources on the subject were searched for it; if one states it, correct the citation. Fix FATAL issues before delivering. Note MAJOR issues in Open Questions. If FATAL issues were found, run one more verification pass after the fixes.
6. **Deliver** — Save the final literature review to `outputs/<slug>.md`, then run `feynman_citation_check` on the final file against the draft:

   ```json
   { "path": "outputs/<slug>.md", "baseline_path": "outputs/.drafts/<slug>-draft.md", "evidence_path": "outputs/.drafts/<slug>-evidence.md" }
   ```

   Fix every title problem and missing URL. For each `notFound`, `deadUrls`, or `possiblyDifferentPaper` item, find the real source or remove the source and every claim that depends only on it. Check each `uncheckedFigures` item against its source and add its evidence row. Restore every dropped figure unless `outputs/.drafts/<slug>-evidence.md` marks it `contradicted`, `absent`, or `no such source`; list the figures you leave out, with the reason, in the provenance file. Run the check again after fixing.

   Write a provenance record alongside it as `outputs/<slug>.provenance.md` listing: date, sources consulted vs. accepted vs. rejected, verification status, and intermediate research files used; for publication-corpus reviews, include the publication-log path and unresolved corpus gaps. Before you stop, verify on disk that both files exist; do not stop at an intermediate cited draft alone.
