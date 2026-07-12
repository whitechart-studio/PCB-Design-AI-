import { z } from 'zod';

export const projectPathSchema = z
  .string()
  .min(1)
  .describe('Path to a KiCad project or design file');
