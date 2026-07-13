export interface AssetWriterPort {
  writeText(path: string, content: string): Promise<void>;
}
