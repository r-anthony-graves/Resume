import json
import logging
import urllib.error
import urllib.request

from django.conf import settings

logger = logging.getLogger('resume')

GITHUB_API_TIMEOUT = 5


def sync_projects_from_github():
    """Fetch the configured GitHub user's public, non-fork repos and upsert them as Projects.

    Best-effort only: any failure (network, rate limit, bad response) is logged and
    swallowed so it can never block server startup. Never deletes existing Projects,
    since a transient API failure returning an empty list shouldn't wipe real data.
    """
    from .models import PersonalInfo, Project, Skill

    personal_info = PersonalInfo.objects.first()
    if not personal_info:
        return

    url = f'https://api.github.com/users/{settings.GITHUB_USERNAME}/repos?per_page=100&sort=updated'
    request = urllib.request.Request(url, headers={'Accept': 'application/vnd.github+json'})

    try:
        with urllib.request.urlopen(request, timeout=GITHUB_API_TIMEOUT) as response:
            repos = json.loads(response.read().decode('utf-8'))
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, json.JSONDecodeError) as e:
        logger.warning(f'GitHub project sync skipped: {e}')
        return

    if not isinstance(repos, list):
        logger.warning(f'GitHub project sync skipped: unexpected response {repos!r}')
        return

    synced = 0
    for repo in repos:
        if repo.get('fork') or repo.get('archived'):
            continue

        defaults = dict(
            title=repo['name'],
            project_url=repo.get('homepage') or '',
            start_date=repo['created_at'][:10],
        )
        # Only take GitHub's description when the repo has one, so a description
        # written locally (admin) isn't blanked by a repo with an empty About field.
        if repo.get('description'):
            defaults['description'] = repo['description']

        project, _ = Project.objects.update_or_create(
            personal_info=personal_info,
            github_url=repo['html_url'],
            defaults=defaults,
        )

        language = repo.get('language')
        if language:
            skill = Skill.objects.filter(personal_info=personal_info, name__iexact=language).first()
            if skill:
                project.technologies.add(skill)

        synced += 1

    logger.info(f'GitHub project sync: upserted {synced} project(s) for {settings.GITHUB_USERNAME}')
