from django import forms
from django.contrib import messages
from django.http import JsonResponse, Http404
from django.shortcuts import render, redirect
from django.views import View
from django.core.mail import send_mail
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
import logging
from datetime import datetime
import json
from django.shortcuts import render
from django.shortcuts import get_object_or_404
from django.http import Http404
from .models import Project, CodeSample, ProjectFramework, ProjectDemo
from ResumeProject import settings
from .models import (
    PersonalInfo,
    Education,
    WorkExperience,
    Skill,
    Project,
    Achievement,
    Contact,
    State
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

def resume(request):
    """Main resume view combining all sections."""
    personal_info = PersonalInfo.objects.first()
    if not personal_info:
        return render(request, '404.html', status=404)

    context = {
        'personal_info': personal_info,
        'education': Education.objects.filter(personal_info=personal_info),
        'work_experience': WorkExperience.objects.filter(personal_info=personal_info),
        'skills': Skill.objects.filter(personal_info=personal_info),
        'projects': Project.objects.filter(personal_info=personal_info),
        'achievements': Achievement.objects.filter(personal_info=personal_info),
    }
    return render(request, 'resume.html', context)

def education_detail(request):
    """Detailed view of education history."""
    personal_info = PersonalInfo.objects.first()
    education = Education.objects.filter(personal_info=personal_info)
    return render(request, 'education.html', {'education': education})

def work_experience_detail(request):
    """Detailed view of work experience."""
    personal_info = PersonalInfo.objects.first()
    experience = WorkExperience.objects.filter(personal_info=personal_info)
    return render(request, 'work_experience.html', {'experience': experience})

def skills_detail(request):
    """Detailed view of skills."""
    personal_info = PersonalInfo.objects.first()
    skills_by_level = {
        'expert': [],
        'advanced': [],
        'intermediate': [],
        'beginner': []
    }

    for skill in Skill.objects.filter(personal_info=personal_info):
        skills_by_level[skill.level].append(skill)

    return render(request, 'skills.html', {'skills_by_level': skills_by_level})

def achievements_detail(request):
    """Detailed view of achievements."""
    personal_info = PersonalInfo.objects.first()
    achievements = Achievement.objects.filter(personal_info=personal_info).select_related('personal_info')
    return render(request, 'achievements.html', {'achievements': achievements})

class AchievementListView(View):
    """Class-based view for listing achievements."""
    template_name = 'achievement_list.html'

    def get(self, request):
        achievements = Achievement.objects.all()
        context = {'achievements': achievements}
        return render(request, self.template_name, context)

def resume_view(request):
    """Basic resume view."""
    return render(request, 'resume.html')

def send_email_smtp(subject, message, to_email, from_email, username, password):
    """Helper function to send emails via SMTP with multiple port attempts."""
    msg = MIMEMultipart()
    msg['Subject'] = subject
    msg['From'] = from_email
    msg['To'] = to_email
    msg.attach(MIMEText(message, 'plain'))

    # Try different SMTP configurations
    smtp_configs = [
        {'port': 25, 'ssl': False, 'name': 'SMTP'},
        {'port': 465, 'ssl': True, 'name': 'SMTPS'},
        {'port': 587, 'ssl': False, 'name': 'Submission'}
    ]

    last_error = None
    for config in smtp_configs:
        try:
            logger.info(f"Attempting to send email via {config['name']} (Port {config['port']})")

            if config['ssl']:
                server = smtplib.SMTP_SSL('localhost', config['port'], timeout=10)
            else:
                server = smtplib.SMTP('localhost', config['port'], timeout=10)

            server.ehlo()

            # Try STARTTLS for non-SSL connections
            if not config['ssl'] and server.has_extn('STARTTLS'):
                server.starttls()
                server.ehlo()

            server.login(username, password)
            server.send_message(msg)
            server.quit()

            logger.info(f"Email sent successfully via {config['name']}")
            return True, None

        except Exception as e:
            last_error = f"Failed on {config['name']} (Port {config['port']}): {str(e)}"
            logger.error(last_error)
            continue

    return False, last_error

def contact(request):
    """Contact form view with explicit success/error messages."""
    form = ContactForm()

    if request.method == 'POST':
        form = ContactForm(request.POST)
        if form.is_valid():
            try:
                cleaned_data = form.cleaned_data

                # Create Contact object
                contact = Contact.objects.create(
                    first_name=cleaned_data['first_name'],
                    last_name=cleaned_data['last_name'],
                    email=cleaned_data['email'],
                    phone=cleaned_data.get('phone', ''),
                    title=cleaned_data.get('title', ''),
                    company=cleaned_data.get('company', ''),
                    city=cleaned_data.get('city', ''),
                    state=cleaned_data.get('state', ''),
                    subject=cleaned_data['subject'],
                    message=cleaned_data['message']
                )

                # Prepare email content
                email_subject = f"Contact Form: {cleaned_data['subject']}"
                email_message = f"""
                New contact form submission:
                
                From: {cleaned_data['first_name']} {cleaned_data['last_name']}
                Email: {cleaned_data['email']}
                Phone: {cleaned_data.get('phone', 'Not provided')}
                Title: {cleaned_data.get('title', 'Not provided')}
                Company: {cleaned_data.get('company', 'Not provided')}
                Location: {cleaned_data.get('city', '')} {cleaned_data.get('state', '')}
                
                Message:
                {cleaned_data['message']}
                
                Sent via: Portfolio Contact Form
                """

                # Send email using the working configuration
                try:
                    result = send_mail(
                        subject=email_subject,
                        message=email_message,
                        from_email=settings.EMAIL_HOST_USER,
                        recipient_list=[settings.EMAIL_HOST_USER],
                        fail_silently=False,
                    )

                    if result:
                        logger.info("Contact form email sent successfully")
                        messages.success(request, '✅ Message sent successfully! Thank you for contacting me. I will get back to you soon.')
                        # Return a new form to clear the fields
                        return render(request, 'contact.html', {'form': ContactForm(), 'email_sent': True})
                    else:
                        logger.error("Failed to send contact form email")
                        messages.error(request, '❌ Failed to send message. Please try again or contact support.')
                        return render(request, 'contact.html', {'form': form, 'email_sent': False})

                except Exception as e:
                    logger.error(f"Failed to send contact form email: {str(e)}")
                    messages.error(request, f'❌ Error sending message: {str(e)}')
                    return render(request, 'contact.html', {'form': form, 'email_sent': False})

            except Exception as e:
                logger.error(f"Error processing contact form: {str(e)}")
                messages.error(request, '❌ Error processing your submission. Please try again.')
                return render(request, 'contact.html', {'form': form, 'email_sent': False})
        else:
            messages.error(request, '❌ Please correct the errors below.')
            return render(request, 'contact.html', {'form': form, 'email_sent': False})

    return render(request, 'contact.html', {'form': form})

class ContactForm(forms.Form):
    """Contact form with validation."""
    first_name = forms.CharField(
        required=True,
        error_messages={'required': 'First name is required'}
    )
    last_name = forms.CharField(
        required=True,
        error_messages={'required': 'Last name is required'}
    )
    email = forms.EmailField(
        required=True,
        error_messages={
            'required': 'Email is required',
            'invalid': 'Please enter a valid email address'
        }
    )
    phone = forms.CharField(
        required=False,
        help_text='Optional - Format: (XXX) XXX-XXXX'
    )
    title = forms.CharField(
        required=False,
        help_text='Optional - Your job title'
    )
    company = forms.CharField(
        required=False,
        help_text='Optional - Your company name'
    )
    city = forms.CharField(
        required=False,
        help_text='Optional - Your city'
    )
    state = forms.ModelChoiceField(
        queryset=State.objects.all().order_by('name'),
        empty_label="Select State",
        required=False,
        to_field_name="code"
    )
    subject = forms.CharField(
        required=True,
        error_messages={'required': 'Subject is required'},
        max_length=200
    )
    message = forms.CharField(
        required=True,
        error_messages={'required': 'Message is required'},
        widget=forms.Textarea(attrs={'rows': 5}),
        min_length=10,
        max_length=2000,
        help_text='Your message (10-2000 characters)'
    )

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Add custom field attributes, placeholders, and styling
        field_classes = 'form-control'

        # Common attributes for all fields
        for field_name, field in self.fields.items():
            field.widget.attrs.update({
                'class': field_classes,
                'id': f'id_{field_name}',
                'placeholder': field.help_text if field.help_text else field.label
            })

        # Specific field customizations
        self.fields['email'].widget.attrs.update({
            'pattern': r'[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$',
            'placeholder': 'email@example.com'
        })

        self.fields['phone'].widget.attrs.update({
            'pattern': r'\(\d{3}\)\s\d{3}-\d{4}',
            'placeholder': '(XXX) XXX-XXXX'
        })

        self.fields['message'].widget.attrs.update({
            'class': f'{field_classes} resize-none',
            'placeholder': 'Type your message here...'
        })

    def clean_phone(self):
        phone = self.cleaned_data.get('phone')
        if phone:
            # Remove any non-digit characters from phone number
            phone = ''.join(filter(str.isdigit, phone))
            # Basic validation for US phone numbers
            if len(phone) != 10:
                raise forms.ValidationError("Please enter a valid 10-digit phone number.")
        return phone

    def clean_message(self):
        message = self.cleaned_data.get('message')
        if message:
            if len(message.strip()) < 10:
                raise forms.ValidationError("Message must be at least 10 characters long.")
            if len(message) > 2000:
                raise forms.ValidationError("Message cannot exceed 2000 characters.")
        return message

    def clean_email(self):
        email = self.cleaned_data.get('email')
        if email:
            email = email.lower().strip()
        return email

def get_states(request):
    """API endpoint to return states as JSON."""
    states = State.objects.all().order_by('name')
    states_list = [{'code': state.code, 'name': state.name} for state in states]
    return JsonResponse({'states': states_list})

def states_api(request):
    """Alternative API endpoint for states."""
    states = list(State.objects.values("code", "name"))
    return JsonResponse({"states": states})


@csrf_exempt
def test_email(request):
    """Enhanced email testing view with form interface."""
    if request.method == 'GET':
        return render(request, 'email_test.html')

    elif request.method == 'POST':
        try:
            # Parse JSON data from request
            data = json.loads(request.body)

            # Extract email details
            subject = data.get('subject', 'Test Email')
            message = data.get('message', 'This is a test email.')
            from_email = data.get('from_email', 'r_anthony@ray.graves.com')
            to_email = data.get('to_email', 'r_anthony@raygraves.com')
            port = int(data.get('port', 25))

            logger.info(f"Starting email test with port {port}")

            # Create specific configuration for requested port
            smtp_config = {
                'port': port,
                'ssl': port == 465,
                'name': 'SMTPS' if port == 465 else 'SMTP'
            }

            # Try to send email
            try:
                if smtp_config['ssl']:
                    server = smtplib.SMTP_SSL('localhost', port, timeout=10)
                else:
                    server = smtplib.SMTP('localhost', port, timeout=10)

                server.ehlo()

                if not smtp_config['ssl'] and server.has_extn('STARTTLS'):
                    server.starttls()
                    server.ehlo()

                # Login and send
                server.login('r_anthony@ray.graves.com', 'Abouraboye_2024')

                # Create email message
                msg = MIMEMultipart()
                msg['Subject'] = subject
                msg['From'] = from_email
                msg['To'] = to_email
                msg.attach(MIMEText(message, 'plain'))

                server.send_message(msg)
                server.quit()

                logger.info(f"Email sent successfully via port {port}")

                return JsonResponse({
                    'status': 'success',
                    'message': f'Email sent successfully via port {port}',
                    'configuration': {
                        'port': port,
                        'from_email': from_email,
                        'to_email': to_email
                    },
                    'timestamp': datetime.now().strftime('%Y-%m-%d %H:%M:%S')
                })

            except Exception as e:
                error_msg = f"Failed to send via port {port}: {str(e)}"
                logger.error(error_msg)
                return JsonResponse({
                    'status': 'error',
                    'message': 'Failed to send email',
                    'error_details': error_msg,
                    'troubleshooting_tips': [
                        f'Check if port {port} is open and available',
                        'Verify James mail server is running',
                        'Check credentials',
                        'Verify firewall settings',
                        'Check James server logs'
                    ]
                }, status=500)



        except json.JSONDecodeError:
            return JsonResponse({
                'status': 'error',
                'message': 'Invalid JSON data',
                'error_details': 'The request body could not be parsed as JSON'
            }, status=400)

        except Exception as e:
            logger.error(f"Unexpected error in email test: {str(e)}")
            return JsonResponse({
                'status': 'error',
                'message': 'An unexpected error occurred',
                'error_details': str(e)
            }, status=500)

# Project and Showcase views (updated)
def projects(request):
    """View for listing all projects - currently shows framework showcase template."""
    try:
        context = {
            'page_title': 'Project List',
            'showcase_component': True  # Flag to load React component
        }
        return render(request, 'showcase_list.html', context)
    except Exception as e:
        logger.error(f"Error in projects view: {str(e)}")
        raise Http404("Projects currently unavailable")

def project_demo(request):
    """View for the project showcase page with framework demonstrations."""
    try:
        context = {
            'page_title': 'Project Framework Showcase',
            'showcase_component': True  # Flag to load React component
        }
        return render(request, 'showcase_list.html', context)
    except Exception as e:
        logger.error(f"Error in project_demo view: {str(e)}")
        raise Http404("Project showcase currently unavailable")
def project_demo(request):
    """View for the project showcase page with framework demonstrations."""
    try:
        projects = Project.objects.all().prefetch_related(
            'demos',
            'demos__framework',
            'code_samples'
        ).order_by('-updated_at')

        return render(request, 'showcase_list.html', {
            'projects': projects,
            'page_title': 'Project Framework Showcase',
            'showcase_component': True  # Flag to load React component
        })
    except Exception as e:
        logger.error(f"Error in project_demo view: {str(e)}")
        raise Http404("Project showcase currently unavailable")

def demo_details(request, project_id, framework_id=None):
    """Detailed view for a specific project demonstration."""
    try:
        project = get_object_or_404(Project, id=project_id)
        demos = project.demos.select_related('framework').all()

        # If framework_id is provided, get specific demo, otherwise get first demo
        if framework_id:
            active_demo = get_object_or_404(ProjectDemo,
                                            project=project,
                                            framework_id=framework_id)
        elif demos.exists():
            active_demo = demos.first()
        else:
            active_demo = None

        context = {
            'project': project,
            'demos': demos,
            'active_demo': active_demo,
            'frameworks': ProjectFramework.objects.filter(demos__project=project).distinct(),
            'page_title': f'{project.title} Demo'
        }
        return render(request, 'showcase_detail.html', context)
    except Exception as e:
        logger.error(f"Error in demo_details view for project {project_id}: {str(e)}")
        raise Http404("Project demonstration not found")

def project_code(request, project_id, filename=None):
    """View for displaying project code samples."""
    try:
        project = get_object_or_404(Project, id=project_id)
        code_samples = project.code_samples.select_related('technology').all()

        # If filename is provided, get specific sample, otherwise get first sample
        if filename:
            active_sample = get_object_or_404(CodeSample,
                                              project=project,
                                              filename=filename)
        elif code_samples.exists():
            active_sample = code_samples.first()
        else:
            active_sample = None

        context = {
            'project': project,
            'code_samples': code_samples,
            'active_sample': active_sample,
            'page_title': f'{project.title} Code'
        }
        return render(request, 'showcase_code.html', context)
    except Exception as e:
        logger.error(f"Error in project_code view for project {project_id}: {str(e)}")
        raise Http404("Code samples not found")

