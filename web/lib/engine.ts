/// The engine did not answer at all. A hosted one sleeps when idle; a local one has to be started.
export function engineUnreachable(url: string): string {
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(url)
    ? `Could not reach the engine at ${url}. Start it with "cd engine && npm run server" and try again.`
    : 'The engine did not answer. It sleeps when nobody is using it, so wait a minute and try again.';
}

/// Why an engine call failed, in words. The engine puts a `message` (or, for a
/// refused ruling, `reasons`) on every error it sends, so an answer without one
/// came from some other program listening on the same port.
export function engineError(url: string, status: number, body: { message?: string; reasons?: string[] }): string {
  if (body.message) return body.message;
  if (body.reasons?.length) return body.reasons.join('. ');
  return `The program at ${url} answered ${status}, but it is not the Bound engine. Something else is using that port: stop it, then start the engine with "cd engine && npm run server".`;
}
