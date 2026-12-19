"""Display styles for the résumé page, chosen on the settings page."""
from django.conf import settings

STYLES = {
    'classic': {
        'label': 'Classic',
        'summary': 'The original résumé layout: timeline, skills and certifications.',
        'template': 'resume.html',
    },
    'board': {
        'label': 'Board',
        'summary': 'Your career as a ticket board: backlog, in progress, done and shipped.',
        'template': 'styles/board.html',
    },
    'workspace': {
        'label': 'Workspace',
        'summary': 'An API-client workspace: your profile as a JSON response and certifications as passing tests.',
        'template': 'styles/workspace.html',
    },
    'profile': {
        'label': 'Profile',
        'summary': 'A code-host profile: sidebar, README, pinned projects and a career activity feed.',
        'template': 'styles/profile.html',
    },
}

SESSION_KEY = 'resume_style'

# Headline and role shown by the new styles. Override in settings.py if needed.
HEADLINE = getattr(settings, 'RESUME_HEADLINE', 'QA Engineer who speaks business')
ROLE = getattr(settings, 'RESUME_ROLE', 'QA Engineer · Business Analyst')


def default_style():
    style = getattr(settings, 'RESUME_DEFAULT_STYLE', 'profile')
    return style if style in STYLES else 'profile'


def current_style(request):
    """?style= previews a style for one page view; otherwise the visitor's saved choice."""
    preview = request.GET.get('style')
    if preview in STYLES:
        return preview
    saved = request.session.get(SESSION_KEY)
    return saved if saved in STYLES else default_style()
