/** Turn a failed request into a sentence a customer can act on. */
export function errorMessage(status: number | undefined, serverError: string | undefined, gotResponse: boolean): string {
  if (!gotResponse) return "Can't reach the server. Check your connection and try again.";
  // A proxy answers for a server that is down or restarting (Vite: bare 500; hosting: 502-504).
  if (status && status >= 502 && status <= 504) return "The server isn't responding right now. Please try again in a minute.";
  if (status && status >= 500 && !serverError) return "The server isn't responding right now. Please try again in a minute.";
  if (status === 429) return `Too many requests (limit: ${serverError || 'reached'}). Please wait a minute and try again.`;
  return serverError || 'Something went wrong. Please try again.';
}
