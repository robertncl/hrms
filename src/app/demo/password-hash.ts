/**
 * Password hashing for accounts registered in the demo.
 *
 * The demo API answers synchronously and has to work on plain-http origins,
 * where `crypto.subtle` doesn't exist, so it can't use WebCrypto's PBKDF2.
 * This is PBKDF2-HMAC-SHA256 (RFC 8018) in plain TypeScript instead, checked
 * against the published test vectors in password-hash.spec.ts. A real API
 * hashes on the server, with a memory-hard function such as Argon2id.
 */

/** Stored as `pbkdf2-sha256$<iterations>$<salt hex>$<hash hex>`. */
const SCHEME = 'pbkdf2-sha256';
export const PASSWORD_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const INITIAL = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

const W = new Uint32Array(64);

/** Runs the SHA-256 compression function over one 64-byte block at `offset`. */
function compress(state: Uint32Array, block: Uint8Array, offset: number) {
    for (let i = 0; i < 16; i++) {
        const j = offset + i * 4;
        W[i] = (block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3];
    }
    for (let i = 16; i < 64; i++) {
        const a = W[i - 15], b = W[i - 2];
        const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
        const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let a = state[0], b = state[1], c = state[2], d = state[3], e = state[4], f = state[5], g = state[6], h = state[7];
    for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    state[0] += a; state[1] += b; state[2] += c; state[3] += d;
    state[4] += e; state[5] += f; state[6] += g; state[7] += h;
}

/** SHA-256 of `data`, continuing from `state` after `prefixBytes` already hashed (a whole number of blocks). */
function finish(state: Uint32Array, data: Uint8Array, prefixBytes = 0): Uint8Array {
    const total = prefixBytes + data.length;
    const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
    padded.set(data);
    padded[data.length] = 0x80;
    const bits = total * 8;
    const end = padded.length;
    padded[end - 4] = (bits >>> 24) & 0xff;
    padded[end - 3] = (bits >>> 16) & 0xff;
    padded[end - 2] = (bits >>> 8) & 0xff;
    padded[end - 1] = bits & 0xff;
    // Lengths over 512 MB would need the high word; passwords never get there.
    padded[end - 5] = Math.floor(bits / 2 ** 32) & 0xff;
    for (let offset = 0; offset < end; offset += 64) compress(state, padded, offset);
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) {
        out[i * 4] = state[i] >>> 24;
        out[i * 4 + 1] = (state[i] >>> 16) & 0xff;
        out[i * 4 + 2] = (state[i] >>> 8) & 0xff;
        out[i * 4 + 3] = state[i] & 0xff;
    }
    return out;
}

export function sha256(data: Uint8Array): Uint8Array {
    return finish(new Uint32Array(INITIAL), data);
}

/**
 * HMAC-SHA256 with the key's inner and outer pads hashed once up front, so
 * each PBKDF2 round costs two short hashes instead of four.
 */
function hmacFor(key: Uint8Array) {
    const block = new Uint8Array(64);
    block.set(key.length > 64 ? sha256(key) : key);
    const inner = new Uint32Array(INITIAL);
    const outer = new Uint32Array(INITIAL);
    compress(inner, block.map((b) => b ^ 0x36), 0);
    compress(outer, block.map((b) => b ^ 0x5c), 0);
    return (message: Uint8Array) => finish(new Uint32Array(outer), finish(new Uint32Array(inner), message, 64), 64);
}

export function pbkdf2Sha256(password: Uint8Array, salt: Uint8Array, iterations: number, length: number): Uint8Array {
    const hmac = hmacFor(password);
    const out = new Uint8Array(length);
    for (let blockIndex = 1, written = 0; written < length; blockIndex++) {
        const first = new Uint8Array(salt.length + 4);
        first.set(salt);
        first.set([blockIndex >>> 24, (blockIndex >>> 16) & 0xff, (blockIndex >>> 8) & 0xff, blockIndex & 0xff], salt.length);
        let u = hmac(first);
        const t = u.slice();
        for (let i = 1; i < iterations; i++) {
            u = hmac(u);
            for (let j = 0; j < t.length; j++) t[j] ^= u[j];
        }
        out.set(t.subarray(0, Math.min(t.length, length - written)), written);
        written += t.length;
    }
    return out;
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) => new Uint8Array((hex.match(/../g) ?? []).map((h) => parseInt(h, 16)));
const utf8 = (text: string) => new TextEncoder().encode(text);

/** A salted hash of `password`, safe to store. */
export function hashPassword(password: string, iterations = PASSWORD_ITERATIONS): string {
    const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    return `${SCHEME}$${iterations}$${toHex(salt)}$${toHex(pbkdf2Sha256(utf8(password), salt, iterations, KEY_BYTES))}`;
}

/** Whether `password` is the one `stored` was made from. Compares in constant time. */
export function verifyPassword(password: string, stored: string): boolean {
    const [scheme, rounds, saltHex, hashHex] = stored.split('$');
    const iterations = Number(rounds);
    if (scheme !== SCHEME || !Number.isInteger(iterations) || iterations < 1 || !saltHex || !hashHex) return false;
    const expected = fromHex(hashHex);
    const actual = pbkdf2Sha256(utf8(password), fromHex(saltHex), iterations, expected.length);
    let difference = actual.length ^ expected.length;
    for (let i = 0; i < expected.length; i++) difference |= actual[i] ^ expected[i];
    return difference === 0;
}
