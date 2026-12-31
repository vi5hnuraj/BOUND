/// Why an engine call failed, in words. The engine puts a `message` (or, for a
/// refused ruling, `reasons`) on every error it sends, so an answer without one
/// came from some other program listening on the same port.
export function engineError(url: string, status: number, body: { message?: string; reasons?: string[] }): string {
  if (body.message) return body.message;
  if (body.reasons?.length) return body.reasons.join('. ');
  return `The program at ${url} answered ${status}, but it is not the Bound engine. Something else is using that port: stop it, then start the engine with "cd engine && npm run server".`;
}
