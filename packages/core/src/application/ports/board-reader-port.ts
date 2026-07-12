import type { BoardReadModel } from '@pcb/contracts';
export interface BoardReaderPort {
  read(path: string): Promise<BoardReadModel>;
}
