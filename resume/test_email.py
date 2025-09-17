from django.core.wsgi import get_wsgi_application
import os
import django
import smtplib
from email.mime.text import MIMEText

# Setup Django environment
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'ResumeProject.settings')
django.setup()

from django.conf import settings
from django.core.mail import send_mail

def test_email():
    """Function to test email sending"""
    try:
        print("\nEmail Settings:")
        print(f"EMAIL_HOST: {settings.EMAIL_HOST}")
        print(f"EMAIL_PORT: {settings.EMAIL_PORT}")
        print(f"EMAIL_USE_TLS: {settings.EMAIL_USE_TLS}")
        print(f"EMAIL_HOST_USER: {settings.EMAIL_HOST_USER}")
        print(f"Sending to: r_anthony@raygraves.com")

        print("\nAttempting to send test email...")
        result = send_mail(
            subject='Test Email from Portfolio Site',
            message='This is a test email sent from your portfolio site using Ionos SMTP.',
            from_email='website@raygraves.com',  # Changed sender
            recipient_list=['r_anthony@raygraves.com'],
            fail_silently=False,
        )

        if result:
            print("\nEmail sent successfully!")
        else:
            print("\nEmail failed to send.")

    except Exception as e:
        print(f"\nError sending email: {str(e)}")
        if isinstance(e, smtplib.SMTPAuthenticationError):
            print("\nAuthentication failed. Please check:")
            print("1. The email account credentials are correct")
            print("2. The sending email address is properly configured in Ionos")

if __name__ == '__main__':
    test_email()