import { Injectable, inject } from '@angular/core';
import type { AuthUser } from './auth';
import { OfflineDatabase, StoredOfflineCredential } from './offline-database';

const PBKDF2_ITERATIONS = 310_000;

export interface OfflineDeviceIdentity {
  deviceId: string;
  deviceName: string;
  publicKey: JsonWebKey;
}

interface OfflineLoginPayload {
  offlineToken: string;
  user: AuthUser;
}

@Injectable({ providedIn: 'root' })
export class OfflineDeviceService {
  private readonly database = inject(OfflineDatabase);

  async getIdentity(): Promise<OfflineDeviceIdentity | null> {
    if (!this.database.available || !globalThis.crypto?.subtle || !globalThis.crypto.randomUUID) return null;
    let stored = await this.database.getDeviceKey();
    if (!stored) {
      const generated = await globalThis.crypto.subtle.generateKey(
        { name: 'ECDSA', namedCurve: 'P-256' },
        true,
        ['sign', 'verify']
      ) as CryptoKeyPair;
      const publicKey = await globalThis.crypto.subtle.exportKey('jwk', generated.publicKey);
      const privateKeyBytes = await globalThis.crypto.subtle.exportKey('pkcs8', generated.privateKey);
      const privateKey = await globalThis.crypto.subtle.importKey(
        'pkcs8',
        privateKeyBytes,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign']
      );
      stored = {
        key: 'terminal',
        deviceId: globalThis.crypto.randomUUID(),
        publicKey,
        privateKey
      };
      await this.database.saveDeviceKey(stored);
    }
    return {
      deviceId: stored.deviceId,
      publicKey: stored.publicKey,
      deviceName: `POS terminal (${navigator.userAgent.slice(0, 40)})`
    };
  }

  async cacheOfflineAccess(username: string, password: string, offlineToken: string, user: AuthUser): Promise<void> {
    const identity = await this.getIdentity();
    if (!identity) throw new Error('Secure offline sign-in is not supported by this browser');
    const claims = this.readTokenClaims(offlineToken);
    if (claims['offline'] !== true || claims['offlineDeviceId'] !== identity.deviceId || claims['id'] !== user.id) {
      throw new Error('The server did not issue offline access for this terminal');
    }

    const salt: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(16));
    const iv: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(12));
    globalThis.crypto.getRandomValues(salt);
    globalThis.crypto.getRandomValues(iv);
    const key = await this.passwordKey(password, salt);
    const ciphertext = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(JSON.stringify({ offlineToken, user } satisfies OfflineLoginPayload))
    );
    const usernameKey = username.trim();
    const record: StoredOfflineCredential = {
      usernameKey,
      username: username.trim(),
      deviceId: identity.deviceId,
      salt: this.toBase64Url(salt),
      iv: this.toBase64Url(iv),
      ciphertext: this.toBase64Url(new Uint8Array(ciphertext)),
      savedAt: new Date().toISOString()
    };
    await this.database.saveOfflineCredential(record);
  }

  async unlockOfflineAccess(username: string, password: string): Promise<{ token: string; user: AuthUser }> {
    const identity = await this.getIdentity();
    const record = await this.database.getOfflineCredential(username);
    if (!identity || !record || record.deviceId !== identity.deviceId) {
      throw new Error('This terminal is not enabled for offline sign-in. Connect online and ask an administrator to approve it first.');
    }

    let plaintext: ArrayBuffer;
    try {
      const key = await this.passwordKey(password, this.fromBase64Url(record.salt));
      plaintext = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: this.fromBase64Url(record.iv) },
        key,
        this.fromBase64Url(record.ciphertext)
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === 'OperationError') {
        throw new Error('Username or password is incorrect');
      }
      throw error;
    }

    const payload = JSON.parse(new TextDecoder().decode(plaintext)) as OfflineLoginPayload;
    const claims = this.readTokenClaims(payload.offlineToken);
    const expiresAt = claims['exp'];
    if (claims['offline'] !== true || claims['offlineDeviceId'] !== identity.deviceId ||
        claims['id'] !== payload.user.id || claims['role'] !== 'seller' ||
        typeof expiresAt !== 'number' || expiresAt * 1000 <= Date.now()) {
      throw new Error('Offline access expired. Connect to the internet and sign in again.');
    }
    return { token: payload.offlineToken, user: payload.user };
  }

  async signRequest(method: string, urlWithParams: string): Promise<{
    deviceId: string;
    timestamp: string;
    signature: string;
  }> {
    const identity = await this.database.getDeviceKey();
    if (!identity) throw new Error('The registered terminal signing key is unavailable');
    const timestamp = String(Date.now());
    const url = new URL(urlWithParams, globalThis.location?.origin || 'https://localhost');
    const message = `${timestamp}\n${method.toUpperCase()}\n${url.pathname}${url.search}`;
    const signatureBytes = await globalThis.crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      identity.privateKey,
      new TextEncoder().encode(message)
    );
    return {
      deviceId: identity.deviceId,
      timestamp,
      signature: this.toBase64Url(new Uint8Array(signatureBytes))
    };
  }

  private async passwordKey(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
    const material = await globalThis.crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return globalThis.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  private readTokenClaims(token: string): Record<string, unknown> {
    const segment = token.split('.')[1];
    if (!segment) throw new Error('Offline access token is malformed');
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='))) as Record<string, unknown>;
  }

  private toBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  private fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }
}
