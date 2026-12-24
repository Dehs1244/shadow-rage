export function stripGta(text: string): string {
  return String(text).replace(/~n~/gi, '\n').replace(/~[a-zA-Z]~/g, '');
}
