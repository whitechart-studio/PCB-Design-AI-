export interface AssetWriterPort {
  writeText(path: string, content: string): Promise<void>;
}

export interface ExclusiveAssetWriterPort {
  writeTextExclusive(path: string, content: string): Promise<void>;
}
