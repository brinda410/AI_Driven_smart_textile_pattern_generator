/** Save a Blob (or data URL) to the user's disk under the given file name. */
export function saveFile(data: Blob | string, filename: string) {
  const url = typeof data === 'string' ? data : URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke later: some browsers start the download asynchronously
  if (typeof data !== 'string') setTimeout(() => URL.revokeObjectURL(url), 10000);
}
