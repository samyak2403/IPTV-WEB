import os
import requests

from backend.core import database
from . import security

# Official MailSetu Email API
# Docs: https://equivalent-alisa-spideyofficial777-c749c4c7.apps.mistral.run/docs
DEFAULT_MAILSETU_BASE = "https://equivalent-alisa-spideyofficial777-c749c4c7.apps.mistral.run"
DEFAULT_MAILSETU_URL = f"{DEFAULT_MAILSETU_BASE}/v1/emails/send"

CHROME_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)


def _resolve_mailsetu_url() -> str:
    raw = (
        os.environ.get("MAILSETU_API_URL", "").strip()
        or os.environ.get("OTP_API_URL", "").strip()
        or DEFAULT_MAILSETU_URL
    )
    cleaned = raw.rstrip("/")
    if not cleaned:
        return DEFAULT_MAILSETU_URL
    if cleaned.endswith("/v1/emails/send"):
        return cleaned
    if cleaned.endswith("/v1/emails"):
        return f"{cleaned}/send"
    return f"{cleaned}/v1/emails/send"


def _build_mailsetu_payload(to_email: str, subject: str, html: str, text: str) -> tuple[dict | None, str]:
    send_mode = os.environ.get("MAILSETU_SEND_MODE", "").strip().lower()
    smtp_id_raw = os.environ.get("MAILSETU_SMTP_ID", "").strip()
    from_addr = os.environ.get("MAILSETU_FROM_EMAIL", "").strip()
    reply_to = os.environ.get("MAILSETU_REPLY_TO", "").strip()

    # Auto-detect mode if MAILSETU_SEND_MODE is not explicitly set:
    # use "smtp" when MAILSETU_SMTP_ID is provided, otherwise "platform"
    if send_mode not in ("smtp", "platform"):
        send_mode = "smtp" if smtp_id_raw else "platform"

    payload: dict = {
        "send_mode": send_mode,
        "to": [to_email],
        "subject": subject[:998],
        "html": html,
        "text": text,
    }

    if send_mode == "smtp":
        if not smtp_id_raw:
            return None, "MAILSETU_SMTP_ID is required when MAILSETU_SEND_MODE=smtp"
        try:
            payload["smtp_id"] = int(smtp_id_raw)
        except ValueError:
            return None, f"MAILSETU_SMTP_ID must be an integer (got '{smtp_id_raw}')"
        if not from_addr:
            return None, "MAILSETU_FROM_EMAIL is required when MAILSETU_SEND_MODE=smtp"
        payload["from"] = from_addr
    else:
        # Platform mode: omit smtp_id; include from only if explicitly configured
        if from_addr:
            payload["from"] = from_addr

    if reply_to:
        payload["reply_to"] = reply_to

    return payload, ""


def _send_via_mailsetu(to_email: str, subject: str, html: str, text: str) -> tuple[bool, str, str]:
    api_key = os.environ.get("MAILSETU_API_KEY", "").strip()
    if not api_key:
        return False, "MAILSETU_API_KEY is not set", ""

    api_url = _resolve_mailsetu_url()
    payload, payload_err = _build_mailsetu_payload(to_email, subject, html, text)
    if payload_err or payload is None:
        return False, payload_err, ""

    try:
        r = requests.post(
            api_url,
            json=payload,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": CHROME_UA,
            },
            timeout=30,
        )
        data = {}
        try:
            data = r.json() or {}
        except Exception:
            pass

        if 200 <= r.status_code < 300 and data.get("status") != "failed":
            msg_id = str(data.get("message_id") or data.get("id") or "")
            return True, "", msg_id

        err_detail = data.get("error") or data.get("message") or r.text[:220]
        return False, f"MailSetu HTTP {r.status_code} ({api_url}): {err_detail}", ""
    except Exception as exc:
        return False, f"MailSetu request failed ({api_url}): {exc}", ""


def send_otp_email(email: str, purpose: str = "verify_email", recipient_name: str = "") -> dict:
    """
    Generate a CSPRNG 6-digit OTP, store its SHA-256 hash in SQLite (10-min TTL),
    and send it via the MailSetu POST /v1/emails/send API.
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

    ok, err, msg_id = _send_via_mailsetu(email, subject, body_html, body_text)
    print(
        f"[OTP:{purpose}] provider=mailsetu to={email} delivered={ok}"
        + (f" id={msg_id}" if msg_id else f" err={err}")
    )
    return {
        "delivered": ok,
        "error": err,
        "provider": "mailsetu",
        "message_id": msg_id,
    }
