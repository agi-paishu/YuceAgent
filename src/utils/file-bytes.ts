const FILE_BYTE_CHUNK_SIZE = 256 * 1024;

const yieldToUi = () => new Promise<void>(resolve => window.setTimeout(resolve, 0));

export const fileToNumberArrayCooperative = async (file: File): Promise<number[]> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const output = new Array<number>(bytes.length);
  for (let offset = 0; offset < bytes.length; offset += FILE_BYTE_CHUNK_SIZE) {
    const end = Math.min(offset + FILE_BYTE_CHUNK_SIZE, bytes.length);
    for (let index = offset; index < end; index += 1) {
      output[index] = bytes[index];
    }
    if (end < bytes.length) {
      await yieldToUi();
    }
  }
  return output;
};
