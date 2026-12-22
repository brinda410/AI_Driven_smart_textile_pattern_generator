/** Turn a failed request into a sentence a customer can act on. */
export function errorMessage(status: number | undefined, serverError: string | undefined, gotResponse: boolean): string {
  if (!gotResponse) return "Can't reach the server. Check your connection and try again.";
  if (status === 429) return `Too many requests (limit: ${serverError || 'reached'}). Please wait a minute and try again.`;
  return serverError || 'Something went wrong. Please try again.';
}
