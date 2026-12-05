import os
import requests

from backend.core import database
from . import security

OTP_SERVICE_BASE = os.environ.get(
    "OTP_API_URL",
    "https://equivalent-alisa-spideyofficial777-c749c4c7.apps.mistral.run",
).strip().rstrip("/")
OTP_API_ENDPOINT = os.environ.get("OTP_API_ENDPOINT", "").strip()

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)


def send_otp_email(email: str, purpose: str = "verify_email", recipient_name: str = "") -> dict:
    """
    Generate a CSPRNG 6-digit OTP, store its SHA-256 hash in SQLite (10-min TTL),
    and dispatch it via the configured OTP email microservice.
    """
    code = security.generate_otp_code()
    database.store_otp_code(email, purpose, security.hash_otp(code), ttl_seconds=600)

    if purpose == "admin_login":
        subject = "IPTVMine Pro — Admin Dashboard Verification OTP"
        body_text = (
            f"Hello {recipient_name or 'Admin'},\n\n"
            f"Your Admin Dashboard login OTP is: {code}\n"
            f"This code expires in 10 minutes. Do not share it with anyone."
        )
    else:
        subject = "IPTVMine Pro — Verify Your Email Address"
        body_text = (
            f"Hello {recipient_name or 'User'},\n\n"
            f"Your IPTVMine Pro email verification OTP is: {code}\n"
            f"This code expires in 10 minutes."
        )

    body_html = (
        f"<div style='font-family:sans-serif;padding:20px;background:#0d1117;color:#f0f6fc;border-radius:10px;'>"
        f"<h2 style='color:#26a69a;margin-top:0;'>{subject}</h2>"
        f"<p>Hello {recipient_name or 'there'},</p>"
        f"<p>Use the verification code below (valid for 10 minutes):</p>"
        f"<div style='font-size:28px;font-weight:700;letter-spacing:6px;padding:12px 18px;"
        f"background:#161b22;border:1px solid #26a69a;border-radius:8px;display:inline-block;'>{code}</div>"
        f"</div>"
    )

    payload = {
        "to": email,
        "email": email,
        "recipient": email,
        "subject": subject,
        "otp": code,
        "code": code,
        "purpose": purpose,
        "message": body_text,
        "text": body_text,
        "html": body_html,
    }

    endpoints = [OTP_API_ENDPOINT] if OTP_API_ENDPOINT else [
        f"{OTP_SERVICE_BASE}/send-otp",
        f"{OTP_SERVICE_BASE}/api/send-otp",
        f"{OTP_SERVICE_BASE}/send-email",
        f"{OTP_SERVICE_BASE}/send",
        f"{OTP_SERVICE_BASE}/",
    ]

    delivered = False
    last_error = ""
    for ep in endpoints:
        if not ep:
            continue
        try:
            r = requests.post(
                ep,
                json=payload,
                headers={"User-Agent": CHROME_UA, "Content-Type": "application/json", "Accept": "application/json"},
                timeout=10,
            )
            if 200 <= r.status_code < 300:
                delivered = True
                break
            last_error = f"HTTP {r.status_code} from {ep}: {r.text[:120]}"
        except Exception as exc:
            last_error = str(exc)

    print(f"[OTP:{purpose}] to={email} delivered={delivered}" + (f" err={last_error}" if not delivered else ""))
    return {
        "delivered": delivered,
        "error": "" if delivered else last_error,
        "provider": OTP_SERVICE_BASE,
    }
