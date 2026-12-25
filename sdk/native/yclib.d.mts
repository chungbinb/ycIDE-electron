export const maxSize: number
export function encodeLibrary(files: Map<string, Buffer>): Buffer
interface Archive { id: string; files: Map<string, Buffer> }
export function readLibraryFile(path: string): Archive
export function decodeLibrary(data: Buffer): Archive
