export interface StructuredDocumentPort {
  load(path: string): Promise<unknown>;
}
