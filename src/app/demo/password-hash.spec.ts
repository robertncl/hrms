import { hashPassword, pbkdf2Sha256, sha256, verifyPassword } from './password-hash';

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const utf8 = (text: string) => new TextEncoder().encode(text);

describe('password hashing', () => {
  it('should compute SHA-256 test vectors', () => {
    expect(hex(sha256(utf8('')))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(hex(sha256(utf8('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hex(sha256(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))))
      .toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });

  it('should compute PBKDF2-HMAC-SHA256 test vectors', () => {
    const derive = (password: string, salt: string, iterations: number, length: number) =>
      hex(pbkdf2Sha256(utf8(password), utf8(salt), iterations, length));
    expect(derive('password', 'salt', 1, 32)).toBe('120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b');
    expect(derive('password', 'salt', 2, 32)).toBe('ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43');
    expect(derive('password', 'salt', 4096, 32)).toBe('c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a');
    expect(derive('passwordPASSWORDpassword', 'saltSALTsaltSALTsaltSALTsaltSALTsalt', 4096, 40))
      .toBe('348c89dbcbd32b2f32d814b8116e84cf2b17347ebc1800181c4e2a1fb8dd53e1c635518c7dac47e9');
  });

  it('should verify only the password a hash was made from', () => {
    const stored = hashPassword('correct horse', 10);
    expect(stored).not.toContain('correct horse');
    expect(verifyPassword('correct horse', stored)).toBeTrue();
    expect(verifyPassword('correct horsE', stored)).toBeFalse();
    expect(verifyPassword('', stored)).toBeFalse();
  });

  it('should salt each hash', () => {
    expect(hashPassword('same', 10)).not.toBe(hashPassword('same', 10));
  });

  it('should refuse anything that is not a stored hash', () => {
    expect(verifyPassword('pw', 'pw')).toBeFalse();
    expect(verifyPassword('pw', 'pbkdf2-sha256$0$00$00')).toBeFalse();
    expect(verifyPassword('pw', 'md5$1$00$00')).toBeFalse();
  });
});
