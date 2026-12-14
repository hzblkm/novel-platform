"""AES-256-GCM encryption for BYOK API keys.

Keys are decrypted only inside the LLM gateway process and are never exposed
through any API response.
"""

import base64
import hashlib

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import get_settings


def _derive_key() -> bytes:
    secret = get_settings().encryption_secret_key
    try:
        candidate = base64.b64decode(secret, validate=True)
        if len(candidate) == 32:
            return candidate
    except Exception:
        pass
    # Deterministic fallback for the dev placeholder value.
    return hashlib.sha256(secret.encode("utf-8")).digest()


def encrypt_secret(plaintext: str) -> tuple[bytes, bytes]:
    """Return (ciphertext, nonce)."""
    nonce = AESGCM.generate_nonce(12)
    ciphertext = AESGCM(_derive_key()).encrypt(nonce, plaintext.encode("utf-8"), None)
    return ciphertext, nonce


def decrypt_secret(ciphertext: bytes, nonce: bytes) -> str:
    return AESGCM(_derive_key()).decrypt(nonce, ciphertext, None).decode("utf-8")


def key_fingerprint(ciphertext: bytes) -> str:
    return hashlib.sha256(ciphertext).hexdigest()[:16]
