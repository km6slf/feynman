---
title: Verifier
description: The verifier agent checks every claim in a draft against its source.
section: Agents
order: 4
---

The verifier post-processes a draft: it anchors each factual claim to a source from the research files, checks that every source URL resolves and supports the claim, and records the exact quote that supports it. Its definition lives in `.feynman/agents/verifier.md`.

## What it does

1. **Anchor claims** -- put the ID of a saved fact, such as `[F1a2b3c]`, after each factual claim. The IDs become numbered citations in the finished report.
2. **Verify URLs** -- fetch each source with `fetch_content`. Dead links and redirects to unrelated content are replaced with an alternative, such as an archived copy, or removed. A timeout or blocked fetch is recorded as not checked, not treated as a dead link.
3. **Check meaning** -- a citation counts only if the source supports the specific number, quote, or conclusion attached to it.
4. **Record evidence** -- save the exact source sentence for each claim to the fact ledger, `outputs/.drafts/<slug>-facts.jsonl`. Code accepts a quote only when it is in text read from that source, so research notes cannot count as evidence. Claims that are `contradicted`, `absent`, `not checked`, or have `no such source` are listed in `outputs/.drafts/<slug>-evidence.md`. A source that cannot be shown to exist is removed together with the claims that depend only on it. Supported figures stay exact. A claim from a real source is removed only when the full text contradicts it or does not contain it, never because the abstract leaves it out. A figure missing from its cited source is first looked for in the other sources, so a wrong citation is corrected rather than the finding lost.
5. **Check paper identity** -- look up each cited DOI or arXiv ID in two indexes (arXiv or Crossref, plus OpenAlex or Semantic Scholar) and flag any title, year, or first-author mismatch instead of keeping the citation silently.
6. **Check retractions** -- look up each cited DOI in Crossref and OpenAlex. A retracted, withdrawn, or removed paper is not used as support for a claim; a corrected one is flagged with a link to the notice. When neither index returns the paper, its status is recorded as not checked.
7. **Audit results** -- scores, benchmarks, tables, figures, dataset sizes, and claims of improvement must map to a source URL, research note, raw artifact, or script. Anything that does not is handled under the same removal rule.
8. **Check the draft against the ledger** -- `feynman_fact_check` lists every figure that no saved quote supports, and builds the numbered citations and Sources list.
9. **Run the citation check** -- `feynman_citation_check` compares titles with arXiv and Crossref, finds identifiers and links that do not exist, and lists figures lost since the draft.

It does not use words like `verified` or `confirmed` unless the underlying evidence is present. When it removes material, it adds a short Removed Unsupported Claims section.

## Tools

The verifier runs with medium thinking and these tools: file and shell tools (`read`, `write`, `edit`, `bash`, `grep`, `find`, `ls`), `web_search`, `fetch_content`, `get_search_content`, `feynman_science_database_search`, `feynman_figure_search`, `feynman_company_filings`, `feynman_fact_save`, `feynman_fact_check`, `feynman_compare`, and `feynman_citation_check`.

## Output

The verifier writes the complete cited document to the output path the workflow assigns. It keeps the draft's structure. It also writes the evidence file.

## Used by

- `/deepresearch` -- cites the draft when researcher subagents were used, before the reviewer runs
- `/lit` -- cites the literature review before the reviewer checks it
- `/draft` -- cites the writer's draft
- `/compare` -- cites the final comparison matrix
- `/audit` -- verifies sources and adds citations for non-trivial audits
