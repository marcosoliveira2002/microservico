import type { PackageDefinition } from '@grpc/proto-loader';
import descriptor from 'protobufjs/ext/descriptor/index.js';

/**
 * O `@grpc/proto-loader` agrupa os descritores por pacote (ex.: `example_v1.proto`,
 * `google_protobuf.proto`) e deixa o campo `dependency` vazio. Clientes de
 * reflection (grpcurl, Postman, Kreya...) precisam dessas dependências para
 * resolver tipos de outros arquivos, como `google.protobuf.Timestamp`.
 *
 * Esta função recalcula e declara as dependências entre os arquivos antes de
 * entregar o package definition ao `ReflectionService`.
 */

interface FieldProto {
  typeName?: string;
}
interface MessageProto {
  name?: string;
  field?: FieldProto[];
  nestedType?: MessageProto[];
  enumType?: { name?: string }[];
}
interface MethodProto {
  inputType?: string;
  outputType?: string;
}
interface FileProto {
  name?: string;
  package?: string;
  dependency?: string[];
  messageType?: MessageProto[];
  enumType?: { name?: string }[];
  service?: { name?: string; method?: MethodProto[] }[];
}
interface Codec {
  decode(bin: Uint8Array): FileProto;
  encode(message: FileProto): { finish(): Uint8Array };
}

const FileDescriptorProto = (descriptor as unknown as { FileDescriptorProto: Codec })
  .FileDescriptorProto;

function indexMessages(
  messages: MessageProto[] | undefined,
  scope: string,
  file: string,
  symbols: Map<string, string>,
): void {
  for (const message of messages ?? []) {
    const fqn = `${scope}.${message.name}`;
    symbols.set(fqn, file);
    for (const nestedEnum of message.enumType ?? []) symbols.set(`${fqn}.${nestedEnum.name}`, file);
    indexMessages(message.nestedType, fqn, file, symbols);
  }
}

function collectReferences(messages: MessageProto[] | undefined, out: Set<string>): void {
  for (const message of messages ?? []) {
    for (const field of message.field ?? []) if (field.typeName) out.add(field.typeName);
    collectReferences(message.nestedType, out);
  }
}

export function linkFileDependencies(definition: PackageDefinition): PackageDefinition {
  const files = new Map<string, FileProto>();
  for (const entry of Object.values(definition)) {
    for (const bin of (entry as { fileDescriptorProtos?: Uint8Array[] }).fileDescriptorProtos ??
      []) {
      const file = FileDescriptorProto.decode(bin);
      if (file.name && !files.has(file.name)) files.set(file.name, file);
    }
  }

  // Símbolo totalmente qualificado (com ponto inicial) → arquivo que o define.
  const symbols = new Map<string, string>();
  for (const [name, file] of files) {
    const scope = file.package ? `.${file.package}` : '';
    indexMessages(file.messageType, scope, name, symbols);
    for (const enumType of file.enumType ?? []) symbols.set(`${scope}.${enumType.name}`, name);
  }

  const encoded = new Map<string, Uint8Array>();
  for (const [name, file] of files) {
    const references = new Set<string>();
    collectReferences(file.messageType, references);
    for (const service of file.service ?? []) {
      for (const method of service.method ?? []) {
        if (method.inputType) references.add(method.inputType);
        if (method.outputType) references.add(method.outputType);
      }
    }
    const dependencies = new Set(file.dependency ?? []);
    for (const reference of references) {
      const owner = symbols.get(reference.startsWith('.') ? reference : `.${reference}`);
      if (owner && owner !== name) dependencies.add(owner);
    }
    file.dependency = [...dependencies];
    encoded.set(name, FileDescriptorProto.encode(file).finish());
  }

  const linked: PackageDefinition = {};
  for (const [key, entry] of Object.entries(definition)) {
    const bins = (entry as { fileDescriptorProtos?: Uint8Array[] }).fileDescriptorProtos;
    linked[key] = bins
      ? ({
          ...entry,
          fileDescriptorProtos: bins.map((bin) => {
            const name = FileDescriptorProto.decode(bin).name;
            return (name && encoded.get(name)) ?? bin;
          }),
        } as typeof entry)
      : entry;
  }
  return linked;
}
