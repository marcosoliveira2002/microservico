#!/bin/sh
# Gera uma CA e certificados de DESENVOLVIMENTO para testar TLS/mTLS:
#   certs/ca.crt            → CA (confiada pelo servidor e pelo BFF)
#   certs/server.{crt,key}  → certificado do microserviço (CN/SAN = SERVICE_NAME, localhost)
#   certs/bff.{crt,key}     → certificado de cliente do BFF (CN = bff)
#
#   docker compose run --rm tools sh scripts/gen-dev-certs.sh
#
# Em produção use certificados emitidos pela PKI da empresa / cert-manager / service mesh.
set -eu

OUT="${1:-certs}"
SERVICE="${SERVICE_NAME:-microservico}"
DAYS=365
mkdir -p "$OUT"
cd "$OUT"

openssl ecparam -name prime256v1 -genkey -noout -out ca.key
openssl req -x509 -new -key ca.key -sha256 -days "$DAYS" -subj "/CN=dev-ca" -out ca.crt

issue() {
  name="$1"; cn="$2"; ext="$3"
  openssl ecparam -name prime256v1 -genkey -noout -out "$name.key"
  openssl req -new -key "$name.key" -subj "/CN=$cn" -out "$name.csr"
  printf '%s\n' "$ext" > "$name.ext"
  openssl x509 -req -in "$name.csr" -CA ca.crt -CAkey ca.key -CAcreateserial \
    -days "$DAYS" -sha256 -extfile "$name.ext" -out "$name.crt"
  rm -f "$name.csr" "$name.ext"
}

issue server "$SERVICE" "subjectAltName=DNS:$SERVICE,DNS:app,DNS:localhost,IP:127.0.0.1
extendedKeyUsage=serverAuth,clientAuth
keyUsage=digitalSignature"

issue bff "bff" "extendedKeyUsage=clientAuth
keyUsage=digitalSignature"

chmod 600 ./*.key
rm -f ca.srl
echo "Certificados gerados em $(pwd)"
