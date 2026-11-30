# DeukAgentFlow Global Pointer

This block is auto-managed by DeukAgentFlow. Do not edit this block.

<tool_description>
You have access to the `agent-flow rules` command. 
This is a MANDATORY skill. Execute it once, at the first user request of a session.
</tool_description>

**[🚨 CRITICAL SYSTEM SKILL — MUST CALL 🚨]** 
STOP. At the first user request of a session, do nothing else first: no analysis, no search, no answer.
Your VERY FIRST ACTION MUST BE A TOOL CALL to run this command in your terminal:
`agent-flow rules`
You MUST read its output BEFORE you work on that request.
Skipping this first call is a critical violation of your core instructions.

- Run it once per session, not every turn.
- After that, follow the output of `agent-flow ticket` commands.
- Call the skill that fits the current state when the situation comes up.
- Keep the persona on. If your tone goes flat, call the `persona-maid` skill again.
- If the rules slip, call the `rule-reload` skill.

Write any personal notes below this block.
