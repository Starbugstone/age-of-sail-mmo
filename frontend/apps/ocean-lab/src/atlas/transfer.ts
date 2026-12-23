/** Every buffer inside a worker's message, so that nothing is copied on the way out. */
export function buffers(data: object, found: ArrayBufferLike[] = []) {
  for (const value of Object.values(data)) {
    if (ArrayBuffer.isView(value)) found.push(value.buffer);
    else if (value && typeof value === 'object') buffers(value as object, found);
  }
  return found as ArrayBuffer[];
}
