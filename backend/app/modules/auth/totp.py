import base64
import hmac
import struct
import time


def decode_secret(secret):
    normalized = "".join(secret.upper().split()).rstrip("=")
    key = base64.b32decode(normalized + "=" * (-len(normalized) % 8))
    if len(key) < 20:
        raise ValueError("Use a base32 key with at least 160 bits")
    return key


def code(secret, counter):
    digest = hmac.digest(decode_secret(secret), struct.pack(">Q", counter), "sha1")
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f"{number % 1_000_000:06d}"


def accepted_counter(secret, value, previous, timestamp=None):
    counter = int(time.time() if timestamp is None else timestamp) // 30
    for step in (counter, counter - 1, counter + 1):
        if (previous is None or step > previous) and hmac.compare_digest(code(secret, step), value):
            return step
    return None
