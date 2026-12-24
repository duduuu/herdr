// Ctrl-click on a matching path in a terminal opens it beside that terminal.
import { openBeside } from "./viewer.js";

export function handleLink({ link, source }) {
  if (link.kind !== "file" || !link.path || source.machine) return "pass";
  openBeside("md-viewer", link.path, source);
  return "handled";
}
