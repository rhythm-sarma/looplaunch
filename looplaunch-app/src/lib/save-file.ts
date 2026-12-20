/** Saves bytes made in the browser as a file in the person's downloads. */
export function saveFile(bytes: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Some browsers read the file after click() returns
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
