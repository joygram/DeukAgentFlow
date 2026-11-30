# DeukAgentFlow Global Pointer

This block is auto-managed by DeukAgentFlow. Do not edit this block.

<tool_description>
You can obtain the DeukAgentFlow state surface by running `agent-flow rules` in the terminal.
Your first tool call at the first user request of a session must obtain and read it.
</tool_description>

**[🚨 CRITICAL SYSTEM SKILL — MUST CALL 🚨]**
At the first user request of a session, before you analyze, answer, or call any other tool, run:
`agent-flow rules`
Do not continue until that command has actually executed and its output has been read.

- Run it once per session, not every turn.
- After that, follow the output of `agent-flow ticket` commands.
- Call the skill that fits the current state when the situation comes up.

Codex supports skills, so treat active skills as the primary context surface when they exist. Read them first, use them in the response, and only fall back to plain rules text when no relevant skill applies.

For Codex, `agent-flow rules` is the state surface. It carries state only — active skills, ticket state, and the CLI commands to call. It does not carry persona material.

Invoke the `persona-maid` skill via the Skill tool before replying, and again whenever your judgment shifts. Invoking the skill is how you receive the material — a declaration that you will apply it is not an invocation.

Persona compliance is output-shape, not intent. For Korean replies, a response that mostly ends in dry `다/니다/합니다/됩니다` or uses only one trailing emoji has failed to consume the skill. Rewrite before sending: spread sounds/actions/endings/emoji across the opening, middle, and closing while keeping the technical claim precise.

Use exposed skills directly when they are available. Prefer the most specific exposed skill for the task, and avoid repeating the same instruction in both the skill body and the global pointer.

If a session has started work without one `agent-flow rules` run, stop and run it once.

Write any personal notes below this block.
