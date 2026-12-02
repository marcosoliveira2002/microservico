/** Representação de `google.protobuf.Timestamp`. */
export interface ProtoTimestamp {
  seconds: number | string;
  nanos: number;
}

export function toProtoTimestamp(date: Date): ProtoTimestamp {
  const ms = date.getTime();
  const seconds = Math.floor(ms / 1000);
  return { seconds, nanos: (ms - seconds * 1000) * 1_000_000 };
}

export function fromProtoTimestamp(timestamp: ProtoTimestamp): Date {
  return new Date(Number(timestamp.seconds) * 1000 + Math.floor(timestamp.nanos / 1_000_000));
}
