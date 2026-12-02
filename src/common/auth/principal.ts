/**
 * Identidade autenticada da requisição, extraída do JWT emitido pelo serviço
 * de autenticação e repassado pelo BFF. O token em si NÃO é guardado aqui
 * para evitar vazamento acidental em logs.
 */
export interface Principal {
  /** Identificador do usuário (claim `sub`). */
  readonly subject: string;
  readonly roles: readonly string[];
  readonly permissions: readonly string[];
  /** ID da sessão no serviço de auth (claim `sid`), quando presente. */
  readonly sessionId?: string;
  readonly expiresAt: Date;
  /** Claims originais (somente leitura) para regras específicas de cada serviço. */
  readonly claims: Readonly<Record<string, unknown>>;
}
