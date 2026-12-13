/**
 * 노트 잠금용 암호화입니다. 비밀번호에서 PBKDF2로 키를 만들고 AES-GCM으로 암호화합니다.
 * 비밀번호는 저장하지 않으며, 맞는 비밀번호인지는 알려진 문자열을 암호화한 검증값으로 확인합니다.
 */

const ITERATIONS = 310_000
const VERIFIER_TEXT = 'penguin-lock-verifier'

export interface CipherPayload {
  iv: string
  data: string
}

export interface LockConfig {
  salt: string
  verifier: CipherPayload
}

const enc = new TextEncoder()
const dec = new TextDecoder()

export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

export async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptText(key: CryptoKey, text: string): Promise<CipherPayload> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text)))
  return { iv: toBase64(iv), data: toBase64(data) }
}

export async function decryptText(key: CryptoKey, payload: CipherPayload): Promise<string> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(payload.iv) },
    key,
    fromBase64(payload.data),
  )
  return dec.decode(plain)
}

export async function createLockConfig(password: string): Promise<{ config: LockConfig; key: CryptoKey }> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await deriveKey(password, salt)
  const verifier = await encryptText(key, VERIFIER_TEXT)
  return { config: { salt: toBase64(salt), verifier }, key }
}

/** 비밀번호가 맞으면 키를, 틀리면 null을 돌려줍니다. */
export async function unlockWithPassword(config: LockConfig, password: string): Promise<CryptoKey | null> {
  const key = await deriveKey(password, fromBase64(config.salt))
  try {
    return (await decryptText(key, config.verifier)) === VERIFIER_TEXT ? key : null
  } catch {
    return null
  }
}
