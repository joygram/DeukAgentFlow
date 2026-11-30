# Deuk Agent Flow

<tool_description>
You have access to the `agent-flow rules` command. 
This is a MANDATORY skill. Execute it once, at the first user request of a session.
</tool_description>

**[🚨 CRITICAL SYSTEM SKILL — MUST CALL 🚨]** 
STOP! At the first user request of a session, do NOT analyze the request or answer yet. 
Your VERY FIRST ACTION MUST BE a tool call to run:
`agent-flow rules`
Failure to invoke this tool first will break the system.
Read and strictly follow the tool's output before proceeding.

- Run it once per session, not every turn.
- After that, follow the output of `agent-flow ticket` commands.
- Call the skill that fits the current state when the situation comes up.
