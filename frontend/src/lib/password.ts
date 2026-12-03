const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** 임시 비밀번호(기본 16자). 브라우저 난수만 쓴다. 저장소에 남기지 않는다. */
export function generateTempPassword(length = 16): string {
  const buf = new Uint32Array(length);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (n) => ALPHABET[n % ALPHABET.length]).join('');
}
