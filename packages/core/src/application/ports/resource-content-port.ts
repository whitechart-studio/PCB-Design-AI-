export interface ResourceContentPort {
  inspect(path: string, maximumBytes: number): Promise<{ bytes: number; sha256: string }>;
  readText(
    path: string,
    maximumBytes: number,
  ): Promise<{ text: string; bytes: number; sha256: string }>;
}
