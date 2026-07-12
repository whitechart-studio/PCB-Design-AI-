export interface WorkspacePolicyPort {
  authorizeRead(path: string): Promise<string>;
  authorizeWrite(path: string): Promise<string>;
}
