// Ctrl-click on a matching path in a terminal opens it in the browser.
import { openInBrowser } from "./viewer.js";

export function handleLink({ link, source }) {
  if (link.kind !== "file" || !link.path || source.machine) return "pass";
  openInBrowser(link.path);
  return "handled";
}
