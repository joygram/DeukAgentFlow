// Type declarations for cli-ticket-home.mjs (pure-read exports used by vscode-extension).
export function resolveHomeTicketDirForWorkspace(workspaceRoot: string, opts?: Record<string, unknown>): string;
export function readWorkspaceId(workspaceRoot: string): string | null;
export function homeTicketRoot(opts?: Record<string, unknown>): string;
export function resolveHomeTicketDir(ticketKey: string, opts?: Record<string, unknown>): string;
