import { resolve } from 'node:path';

/**
 * Raiz do projeto. Funciona tanto a partir de `src/config` (testes/tsx)
 * quanto de `dist/config` (build), pois ambos estão dois níveis abaixo da raiz.
 */
export const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');

/** Diretório com os contratos `.proto` (compartilhados com o BFF). */
export const PROTO_DIR = resolve(PROJECT_ROOT, 'proto');
