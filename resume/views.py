from django import forms
from django.conf import settings
from django.contrib import messages
from django.http import JsonResponse, Http404
import json

from django.shortcuts import render, get_object_or_404, redirect
from django.views.decorators.http import require_http_methods
from django.core.mail import send_mail
import logging
from .models import (
    PersonalInfo,
    Education,
    WorkExperience,
    Skill,
    Certification,
    Project,
    Achievement,
    Contact,
    State,
    CodeSample,
    ProjectFramework,
    ProjectDemo,
)
from . import styles
from .templatetags import resume_extras
from django.utils.text import slugify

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
        'certifications': Certification.objects.filter(personal_info=personal_info),
        'projects': Project.objects.filter(personal_info=personal_info),
        'achievements': Achievement.objects.filter(personal_info=personal_info),
    }
    style = styles.current_style(request)
    if style != 'classic':
        context.update(_styled_context(personal_info, context, style))
    return render(request, styles.STYLES[style]['template'], context)


def _styled_context(personal_info, context, style):
    """Extra data shared by the Board, Workspace and Profile styles."""
    certs = list(context['certifications'])
    jobs = list(context['work_experience'])
    education = list(context['education'])
    projects = list(context['projects'])
    certs_done = [c for c in certs if c.completion_date]
    certs_open = [c for c in certs if not c.completion_date]
    digits = ''.join(ch for ch in personal_info.phone if ch.isdigit())
    phone = f'({digits[:3]}) {digits[3:6]}-{digits[6:]}' if len(digits) == 10 else personal_info.phone

    profile_json = {
        'name': f'{personal_info.first_name} {personal_info.last_name}',
        'role': styles.ROLE,
        'location': f'{personal_info.city}, {personal_info.state}',
        'skills': [s.name for s in context['skills']],
        'education': [
            {'degree': e.degree, 'school': e.institution,
             'year': e.end_date.year if e.end_date else None}
            for e in education
        ],
        'roles': [f'{j.position}, {j.company}' for j in jobs[:6]],
        'projects': [p.title for p in projects],
        'contact': personal_info.email,
    }

    # Career activity feed for the Profile style, newest first.
    activity = []
    for c in certs_done:
        activity.append({'date': c.completion_date, 'title': f'Earned {c.name}',
                         'meta': f'{c.issuing_organization} · {c.completion_date:%b %Y}'})
    for e in education:
        if e.end_date:
            activity.append({'date': e.end_date, 'title': f'Completed {e.degree}',
                             'meta': f'{e.institution} · {e.end_date:%b %Y}'})
    for j in jobs:
        activity.append({'date': j.start_date, 'title': f'{j.position} · {j.company}',
                         'meta': resume_extras.years(j)})
    activity.sort(key=lambda a: a['date'], reverse=True)

    return {
        'style': style,
        'styles': styles.STYLES,
        'headline': styles.HEADLINE,
        'role': styles.ROLE,
        'phone_display': phone,
        'initials': f'{personal_info.first_name[:1]}{personal_info.last_name[:1]}'.upper(),
        'certs_done': certs_done,
        'certs_open': certs_open,
        'projects_list': projects,
        'jobs': jobs,
        'slug': slugify(f'{personal_info.first_name} {personal_info.last_name}'),
        'counts': {
            'open': len(certs_open) + len(projects),
            'done': len(certs_done) + len(education),
            'board': len(jobs) + len(certs) + len(education) + len(projects),
        },
        'profile_json': json.dumps(profile_json, indent=2, ensure_ascii=False),
        'activity': activity[:8],
    }


@require_http_methods(['GET', 'POST'])
def resume_settings(request):
    """Let a visitor pick which style the résumé page uses. Saved in their session."""
    if request.method == 'POST':
        choice = request.POST.get('style')
        if choice in styles.STYLES:
            request.session[styles.SESSION_KEY] = choice
            messages.success(request, f'Résumé style set to {styles.STYLES[choice]["label"]}.')
            return redirect('resume:home')
        messages.error(request, 'Please choose one of the styles.')
    return render(request, 'settings.html', {
        'styles': styles.STYLES,
        'current': styles.current_style(request),
    })

def education_detail(request):
    """Detailed view of education history."""
    personal_info = PersonalInfo.objects.first()
    context = {
        'education': Education.objects.filter(personal_info=personal_info),
        'certifications': Certification.objects.filter(personal_info=personal_info),
    }
    return render(request, 'education.html', context)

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
    context = {
        'achievements': Achievement.objects.filter(personal_info=personal_info).select_related('personal_info'),
        'certifications': Certification.objects.filter(personal_info=personal_info),
    }
    return render(request, 'achievements.html', context)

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


# Project and Showcase views (updated)
def projects(request):
    """View for listing all projects, showcasing public repos."""
    try:
        context = {
            'projects': Project.objects.all().prefetch_related('technologies').order_by('-start_date'),
            'page_title': 'Projects',
        }
        return render(request, 'showcase_list.html', context)
    except Exception as e:
        logger.error(f"Error in projects view: {str(e)}")
        raise Http404("Projects currently unavailable")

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

