from django.contrib import admin
from django.utils.html import format_html
from django.urls import reverse
from django.db.models import Count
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
    ProjectFramework,
    ProjectDemo,
)

@admin.register(PersonalInfo)
class PersonalInfoAdmin(admin.ModelAdmin):
    list_display = ('full_name', 'email', 'phone', 'city', 'state', 'created_at', 'updated_at')
    search_fields = ('first_name', 'last_name', 'email', 'phone')
    list_filter = ('state', 'created_at', 'updated_at')
    readonly_fields = ('created_at', 'updated_at')

    def full_name(self, obj):
        return f"{obj.first_name} {obj.last_name}"
    full_name.short_description = 'Name'

@admin.register(Education)
class EducationAdmin(admin.ModelAdmin):
    list_display = ('institution', 'degree', 'field_of_study', 'start_date', 'end_date', 'gpa')
    list_filter = ('degree', 'start_date', 'end_date')
    search_fields = ('institution', 'degree', 'field_of_study')
    ordering = ('-end_date', '-start_date')
    readonly_fields = ('created_at', 'updated_at')

@admin.register(WorkExperience)
class WorkExperienceAdmin(admin.ModelAdmin):
    list_display = ('position', 'company', 'location', 'duration', 'start_date', 'end_date')
    list_filter = ('company', 'city', 'state', 'start_date', 'end_date')
    search_fields = ('position', 'company', 'city', 'state', 'description')
    ordering = ('-end_date', '-start_date')
    readonly_fields = ('created_at', 'updated_at')

    def location(self, obj):
        return f"{obj.city}, {obj.state}"
    location.short_description = 'Location'

    def duration(self, obj):
        if obj.end_date:
            return f"{obj.start_date.strftime('%b %Y')} - {obj.end_date.strftime('%b %Y')}"
        return f"{obj.start_date.strftime('%b %Y')} - Present"
    duration.short_description = 'Duration'

@admin.register(Skill)
class SkillAdmin(admin.ModelAdmin):
    list_display = ('name', 'level', 'project_count', 'created_at', 'updated_at')
    list_filter = ('level', 'created_at', 'updated_at')
    search_fields = ('name',)
    ordering = ('level', 'name')
    readonly_fields = ('created_at', 'updated_at')

    def project_count(self, obj):
        count = obj.projects.count()
        return format_html('<a href="{}?technologies__id__exact={}">{} projects</a>',
                           reverse('admin:resume_project_changelist'),
                           obj.id,
                           count)
    project_count.short_description = 'Used in Projects'

@admin.register(Certification)
class CertificationAdmin(admin.ModelAdmin):
    list_display = ('name', 'issuing_organization', 'completion_date', 'created_at')
    list_filter = ('issuing_organization', 'completion_date')
    search_fields = ('name', 'issuing_organization', 'description')
    ordering = ('-completion_date', 'name')
    readonly_fields = ('created_at', 'updated_at')

@admin.register(Project)
class ProjectAdmin(admin.ModelAdmin):
    list_display = ('title', 'display_technologies', 'demo_count', 'github_url_link', 'created_at')
    list_filter = ('technologies', 'created_at', 'updated_at')
    search_fields = ('title', 'description', 'technologies__name')
    filter_horizontal = ('technologies',)
    readonly_fields = ('created_at', 'updated_at')

    def display_technologies(self, obj):
        return ", ".join([tech.name for tech in obj.technologies.all()])
    display_technologies.short_description = 'Technologies'

    def demo_count(self, obj):
        count = obj.demos.count()
        return format_html('<a href="{}?project__id__exact={}">{} demos</a>',
                           reverse('admin:resume_projectdemo_changelist'),
                           obj.id,
                           count)
    demo_count.short_description = 'Demos'

    def github_url_link(self, obj):
        if obj.github_url:
            return format_html('<a href="{}" target="_blank">GitHub</a>', obj.github_url)
        return "-"
    github_url_link.short_description = 'GitHub'

@admin.register(Achievement)
class AchievementAdmin(admin.ModelAdmin):
    list_display = ('title', 'date_achieved', 'has_image', 'created_at')
    list_filter = ('date_achieved', 'created_at')
    search_fields = ('title', 'description')
    readonly_fields = ('created_at', 'updated_at')

    def has_image(self, obj):
        return bool(obj.image)
    has_image.boolean = True
    has_image.short_description = 'Has Image'

@admin.register(Contact)
class ContactAdmin(admin.ModelAdmin):
    list_display = ('full_name', 'email', 'company', 'subject', 'created_at')
    list_filter = ('created_at', 'state')
    search_fields = ('first_name', 'last_name', 'email', 'company', 'subject', 'message')
    readonly_fields = ('created_at',)

    def full_name(self, obj):
        return f"{obj.first_name} {obj.last_name}"
    full_name.short_description = 'Name'

@admin.register(State)
class StateAdmin(admin.ModelAdmin):
    list_display = ('code', 'name')
    search_fields = ('code', 'name')
    ordering = ('name',)

@admin.register(ProjectFramework)
class ProjectFrameworkAdmin(admin.ModelAdmin):
    list_display = ('name', 'language', 'demo_count', 'created_at', 'updated_at')
    list_filter = ('language', 'created_at')
    search_fields = ('name', 'language', 'description')
    readonly_fields = ('created_at', 'updated_at')

    def demo_count(self, obj):
        count = obj.projectdemo_set.count()
        return format_html('<a href="{}?framework__id__exact={}">{} demos</a>',
                           reverse('admin:resume_projectdemo_changelist'),
                           obj.id,
                           count)
    demo_count.short_description = 'Demos'

@admin.register(ProjectDemo)
class ProjectDemoAdmin(admin.ModelAdmin):
    list_display = ('project', 'framework', 'has_demo_url', 'created_at', 'updated_at')
    list_filter = ('framework', 'created_at', 'updated_at')
    search_fields = ('project__title', 'framework__name')
    readonly_fields = ('created_at', 'updated_at')

    def has_demo_url(self, obj):
        return bool(obj.demo_url)
    has_demo_url.boolean = True
    has_demo_url.short_description = 'Has Demo URL'

    actions = ['mark_as_featured']

    def mark_as_featured(self, request, queryset):
        updated = queryset.update(is_featured=True)
        self.message_user(request, f'{updated} demos were marked as featured.')
    mark_as_featured.short_description = 'Mark selected demos as featured'

# Customize admin site header and title
admin.site.site_header = 'Portfolio Administration'
admin.site.site_title = 'Portfolio Admin Portal'
admin.site.index_title = 'Welcome to Portfolio Admin Portal'