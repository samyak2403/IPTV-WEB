import os
import requests

from backend.core import database
from . import security

# MailsSetu Transactional Email API (https://app.mailssetu.in/api-reference)
MAILSETU_API_KEY = os.environ.get("MAILSETU_API_KEY", "").strip()
MAILSETU_FROM_EMAIL = os.environ.get("MAILSETU_FROM_EMAIL", "").strip()
MAILSETU_API_URL = os.environ.get("MAILSETU_API_URL", "https://api.mailssetu.in/v1/emails").strip()

# Fallback custom OTP webhook (used only if MAILSETU_API_KEY is not configured)
OTP_SERVICE_BASE = os.environ.get(
    "OTP_API_URL",
    "https://equivalent-alisa-spideyofficial777-c749c4c7.apps.mistral.run",
).strip().rstrip("/")
OTP_API_ENDPOINT = os.environ.get("OTP_API_ENDPOINT", "").strip()

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)


def _send_via_mailsetu(to_email: str, subject: str, html: str, text: str) -> tuple[bool, str, str]:
    api_key = os.environ.get("MAILSETU_API_KEY", MAILSETU_API_KEY).strip()
    from_addr = os.environ.get("MAILSETU_FROM_EMAIL", MAILSETU_FROM_EMAIL).strip()
    api_url = os.environ.get("MAILSETU_API_URL", MAILSETU_API_URL).strip() or "https://api.mailssetu.in/v1/emails"

    if not api_key:
        return False, "MAILSETU_API_KEY is not set", ""
    if not from_addr:
        return False, "MAILSETU_FROM_EMAIL is not set (must be a verified sender in MailsSetu)", ""

    # 1. Use official MailsSetu Python SDK if installed
    try:
        from mailsetu import MailSetu  # type: ignore
        client = MailSetu(api_key)
        res = client.emails.send(
            from_=from_addr,
            to=[to_email],
            subject=subject,
            html=html,
            text=text,
        )
        msg_id = res.get("id", "") if isinstance(res, dict) else getattr(res, "id", "")
        return True, "", str(msg_id)
    except ImportError:
        pass
    except Exception as sdk_exc:
        print(f"[MailSetu SDK] fallback to REST API: {sdk_exc}")

    # 2. Direct MailsSetu REST API: POST https://api.mailssetu.in/v1/emails
    try:
        r = requests.post(
            api_url,
            json={
                "from": from_addr,
                "to": [to_email],
                "subject": subject,
                "html": html,
                "text": text,
            },
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": CHROME_UA,
            },
            timeout=12,
        )
        if 200 <= r.status_code < 300:
            data = {}
            try:
                data = r.json() or {}
            except Exception:
                pass
            return True, "", str(data.get("id") or "")
        return False, f"MailSetu HTTP {r.status_code}: {r.text[:180]}", ""
    except Exception as exc:
        return False, f"MailSetu request failed: {exc}", ""


def send_otp_email(email: str, purpose: str = "verify_email", recipient_name: str = "") -> dict:
    """
    Generate a CSPRNG 6-digit OTP, store its SHA-256 hash in SQLite (10-min TTL),
    and dispatch it via MailsSetu (primary) or custom OTP_API_URL (fallback).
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
        f"<div style='font-family:system-ui,sans-serif;padding:24px;background:#0d1117;color:#f0f6fc;border-radius:12px;max-width:480px;'>"
        f"<h2 style='color:#26a69a;margin:0 0 12px;'>{subject}</h2>"
        f"<p style='margin:0 0 12px;'>Hello {recipient_name or 'there'},</p>"
        f"<p style='margin:0 0 16px;color:#9aa7b8;'>Use the 6-digit verification code below (valid for 10 minutes):</p>"
        f"<div style='font-size:30px;font-weight:800;letter-spacing:8px;padding:14px 20px;"
        f"background:#161b22;border:1px solid #26a69a;border-radius:10px;display:inline-block;color:#ffffff;'>{code}</div>"
        f"</div>"
    )

    # Primary: MailsSetu transactional email API
    if os.environ.get("MAILSETU_API_KEY", MAILSETU_API_KEY).strip():
        ok, err, msg_id = _send_via_mailsetu(email, subject, body_html, body_text)
        print(f"[OTP:{purpose}] provider=mailsetu to={email} delivered={ok}" + (f" id={msg_id}" if msg_id else f" err={err}"))
        return {"delivered": ok, "error": err, "provider": "mailsetu", "message_id": msg_id}

    # Fallback: Custom OTP webhook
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

    print(f"[OTP:{purpose}] provider=custom to={email} delivered={delivered}" + (f" err={last_error}" if not delivered else ""))
    return {"delivered": delivered, "error": "" if delivered else last_error, "provider": OTP_SERVICE_BASE}
