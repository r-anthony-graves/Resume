# ResumeProject/urls.py
from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from django.views.generic import TemplateView

urlpatterns = [
    # Root URL pattern for landing page
    path('', TemplateView.as_view(template_name='landing.html'), name='landing'),
    # Admin URLs
    path('admin/', admin.site.urls),
    # Resume app URLs - remove the leading slash
    path('resume/', include('resume.urls')),  # Changed from '/'
    # API URLs
    path('api/', include(('resume.urls', 'resume_api'), namespace='resume_api')),
    # Projects app URLs
    # path('projects/', include('projects.urls')),
]

if settings.DEBUG:
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)