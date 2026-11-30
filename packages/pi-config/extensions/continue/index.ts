/**
 * Continue: a bare "continue" (or "go on", "next") means "pick up from where
 * things are now", not "wait for what you were waiting on". The user may
 * have merged the pull request, closed the issue or pushed meanwhile, so the
 * input is rewritten to check the current state first instead of sleeping
 * or polling CI.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const CONTINUE = /^\s*(continue|go on|go ahead|carry on|next|keep going)[.!]?\s*$/i;

const INSTRUCTION = `Continue. Don't sleep or poll: first check the current state once (e.g. \`gh pr view <pr> --json state,mergedAt\`, \`gh pr checks <pr>\`, \`git status\`), then act on it:
- the pull request is merged or closed: the task is done; move on to the next issue by priority (the /next-issue workflow), with the handoff tool if this session holds an unrelated task;
- CI failed: fix the failing checks;
- CI is still running: say so in one line and stop, without waiting;
- otherwise: carry on with the remaining work.`;

export default function (pi: ExtensionAPI) {
  pi.on("input", async (event) => {
    if (event.source !== "extension" && CONTINUE.test(event.text)) {
      return { action: "transform", text: INSTRUCTION };
    }
    return { action: "continue" };
  });
}
