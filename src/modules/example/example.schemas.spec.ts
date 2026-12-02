import { createExampleSchema, listExamplesSchema, updateExampleSchema } from './example.schemas.js';

const id = '0190f2a4-7c1d-7d6e-9f00-112233445566';

describe('example schemas', () => {
  it('normaliza texto e mapeia enum do proto para o domínio', () => {
    const parsed = createExampleSchema.parse({
      name: '  Nome válido ',
      status: 'EXAMPLE_STATUS_INACTIVE',
    });
    expect(parsed).toEqual({ name: 'Nome válido', status: 'INACTIVE' });
  });

  it('trata UNSPECIFIED como ausente', () => {
    expect(
      createExampleSchema.parse({ name: 'abc', status: 'EXAMPLE_STATUS_UNSPECIFIED' }).status,
    ).toBeUndefined();
  });

  it('rejeita campos desconhecidos, caracteres de controle e bidi', () => {
    expect(createExampleSchema.safeParse({ name: 'abc', admin: true }).success).toBe(false);
    const nul = String.fromCodePoint(0x00);
    const rightToLeftOverride = String.fromCodePoint(0x202e);
    expect(createExampleSchema.safeParse({ name: `ab${nul}c` }).success).toBe(false);
    expect(createExampleSchema.safeParse({ name: `abc${rightToLeftOverride}evil` }).success).toBe(
      false,
    );
  });

  it('rejeita enum desconhecido', () => {
    expect(createExampleSchema.safeParse({ name: 'abc', status: 99 }).success).toBe(false);
  });

  it('list: pageSize 0/ausente vira 20 e limita a 100', () => {
    expect(listExamplesSchema.parse({}).pageSize).toBe(20);
    expect(listExamplesSchema.parse({ pageSize: 0 }).pageSize).toBe(20);
    expect(listExamplesSchema.safeParse({ pageSize: 101 }).success).toBe(false);
  });

  it('update: exige ao menos um campo e descrição vazia limpa o valor', () => {
    expect(updateExampleSchema.safeParse({ id, version: 1 }).success).toBe(false);
    expect(updateExampleSchema.parse({ id, version: 1, description: '' }).description).toBeNull();
    expect(updateExampleSchema.safeParse({ id: 'nao-uuid', version: 1, name: 'abc' }).success).toBe(
      false,
    );
  });
});
