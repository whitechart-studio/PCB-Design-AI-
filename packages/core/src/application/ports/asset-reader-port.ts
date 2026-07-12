export interface AssetReaderPort {
  readText(path: string): Promise<string>;
  exists(path: string): Promise<boolean>;
}
