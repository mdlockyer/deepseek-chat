# SPEC: `slices/deep-research` (high-effort multi-pass research workflow & verified research profile)

## Purpose

Provides the opt-in **Deep Research** workflow mode, cleanly separated from everyday Web Search
(`slices/web-research`) and general-purpose subagents (`slices/subagents`). Contributes a composer
toggle (`chat-demo:deep-research`, auto-disarming once a report finishes), a standalone 5-step
research workflow prompt, and the quote-verified `'research'` `AgentProfileSpec` backed purely by
stateless verification over child tool results.

## Public entrypoint

`createDeepResearchSlice({ store, params? })` returns:

| Member                                     | Meaning                                                                                                                              |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| `capability`                               | `ToolCapability` (`id: 'deep-research'`, composer toggle, `declareAgentProfiles`, workflow `instructions`, auto-disarm `turnHooks`). |
| `researchProfile`                          | Clean-context `'research'` `AgentProfileSpec` (`finish_research`, stateless verbatim quote verification over `run.toolResults`).     |
| `isEnabled()`, `setEnabled()`, `subscribe` | Instance-scoped read/write accessors for `chat-demo:deep-research`.                                                                  |
| `dispose()`                                | Clears toggle listeners.                                                                                                             |

## Behavioural invariants

1. **Toggle & auto-disarm.** Reads/writes `chat-demo:deep-research` (default `false`). When a turn
   settles with `reason === 'done'` and `enabledCapabilities?.['deep-research']` was true for that
   turn, automatically resets the toggle to `false` so follow-up messages stay normal. Stays armed
   on `'user'` stop, `'interrupted'`, `'roundLimit'`, or when another turn finishes while Deep
   Research was not active on that turn.
2. **Profile declaration.** `declareAgentProfiles` returns `[researchProfile]` iff
   `enabledCapabilities['deep-research']` is true; declares zero top-level tools of its own.
3. **Standalone workflow instructions.** `instructions` returns the 5-step research workflow prompt
   for `audience === 'reply'` iff `enabledCapabilities?.['deep-research']` is true, with zero em
   dashes and zero references to sibling slice tool names.
4. **Stateless deterministic quote verification.** `researchProfile` runs with `context: 'clean'`,
   `finishMode: 'tool'` (`finish_research`), and `tools: ['web_search', 'web_scrape', 'read_file', 'list_files']`.
   `task` accepts non-blank `task` or `objective` and rejects blank inputs. `complete(output, run)`
   marks a cited source `'verified'` iff its non-empty verbatim quote matches (after stripping the
   `Title:`/`URL:` scrape header, stripping inline and block-level Markdown formatting, and
   normalizing whitespace, with ordered `...`/`…` spans) the scraped body content of a successful
   `web_scrape` tool result in `run.toolResults` matching that URL, and meets `minQuoteChars`
   whenever the scraped body itself is at least `minQuoteChars` long; `web_search` snippets and
   title-only echoes never verify a quote.
5. **Multi-instance isolation.** All state and listeners live inside the factory closure.

## Facts

None consumed or published.

## Tunable parameters

| Parameter       | Default | Meaning                                                |
| :-------------- | :------ | :----------------------------------------------------- |
| `maxRounds`     | `12`    | Default round limit for `'research'` profile runs.     |
| `maxToolCalls`  | `16`    | Default tool-call limit for `'research'` profile runs. |
| `minQuoteChars` | `12`    | Minimum normalized quote length for body verification. |
