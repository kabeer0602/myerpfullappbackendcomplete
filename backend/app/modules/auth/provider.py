import asyncio
import smtplib
import ssl
from email.message import EmailMessage

import httpx


class Delivery:
    def __init__(self, config):
        self.config = config

    def email(self, to, code, purpose):
        config = self.config
        message = EmailMessage()
        message["From"] = config.smtp_sender
        message["To"] = to
        message["Subject"] = "Smart Medical ERP verification"
        message.set_content(f"Your {purpose.replace('_', ' ')} code is {code}. It expires in 10 minutes.")
        with smtplib.SMTP(config.smtp_host, config.smtp_port, timeout=8) as client:
            if config.smtp_starttls:
                client.starttls(context=ssl.create_default_context())
            if config.smtp_username and config.smtp_password:
                client.login(config.smtp_username, config.smtp_password.get_secret_value())
            client.send_message(message)

    async def send(self, channel, to, code, purpose):
        config = self.config
        if channel == "email":
            await asyncio.to_thread(self.email, to, code, purpose)
            return
        if config.sms_provider == "development" and config.app_env != "production":
            await asyncio.to_thread(self.email, config.dev_sms_inbox, code, purpose)
            return
        async with httpx.AsyncClient(timeout=8) as client:
            response = await client.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{config.twilio_sid}/Messages.json",
                auth=(config.twilio_sid, config.twilio_token.get_secret_value()),
                data={"To": to, "From": config.twilio_sender,
                      "Body": f"Smart Medical ERP code: {code}. Valid for 10 minutes."},
            )
            response.raise_for_status()
