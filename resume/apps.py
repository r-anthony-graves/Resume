# resume/apps.py
import os
import sys

from django.apps import AppConfig


class ResumeConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'resume'

    def ready(self):
        # Only sync when actually serving via `manage.py runserver`, and only in the
        # live reloaded process (not the autoreloader's watcher process), so this
        # never runs during migrate/makemigrations/shell/tests.
        if 'runserver' not in sys.argv or os.environ.get('RUN_MAIN') != 'true':
            return

        from .github_sync import sync_projects_from_github
        sync_projects_from_github()
