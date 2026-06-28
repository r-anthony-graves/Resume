from django.core.exceptions import ValidationError
from django.db import models
from django.contrib.auth.models import User
import uuid
from django.utils import timezone


class PersonalInfo(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='personal_info')
    first_name = models.CharField(max_length=100)
    last_name = models.CharField(max_length=100)
    email = models.EmailField()
    phone = models.CharField(max_length=20)
    address1 = models.CharField(max_length=200)
    address2 = models.CharField(max_length=200, blank=True)
    city = models.CharField(max_length=100)
    state = models.CharField(max_length=50)
    zip_code = models.CharField(max_length=10)
    linkedin = models.URLField(blank=True)
    github = models.URLField(blank=True)
    portfolio = models.URLField(blank=True)
    summary = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Personal Information"
        verbose_name_plural = "Personal Information"
        ordering = ['-updated_at']

    def __str__(self):
        return f"{self.first_name} {self.last_name}"

class Education(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    personal_info = models.ForeignKey(PersonalInfo, on_delete=models.CASCADE, related_name='education')
    institution = models.CharField(max_length=200)
    degree = models.CharField(max_length=200)
    field_of_study = models.CharField(max_length=200)
    start_date = models.DateField(null=True, blank=True)
    end_date = models.DateField(null=True, blank=True)
    gpa = models.DecimalField(max_digits=3, decimal_places=2, blank=True, null=True)
    description = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Education"
        verbose_name_plural = "Education"
        ordering = ['-end_date', '-start_date']

    def __str__(self):
        return f"{self.degree} at {self.institution}"

class WorkExperience(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    personal_info = models.ForeignKey(PersonalInfo, on_delete=models.CASCADE, related_name='work_experience')
    company = models.CharField(max_length=200)
    position = models.CharField(max_length=200)
    city = models.CharField(max_length=100)
    state = models.CharField(max_length=50)
    start_date = models.DateField()
    end_date = models.DateField(null=True, blank=True)
    description = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Work Experience"
        verbose_name_plural = "Work Experience"
        ordering = ['-end_date', '-start_date']

    def __str__(self):
        return f"{self.position} at {self.company}"

class Skill(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    personal_info = models.ForeignKey(PersonalInfo, on_delete=models.CASCADE, related_name='skills')
    name = models.CharField(max_length=100)
    level = models.CharField(max_length=50, choices=[
        ('beginner', 'Beginner'),
        ('intermediate', 'Intermediate'),
        ('advanced', 'Advanced'),
        ('expert', 'Expert')
    ])
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Skill"
        verbose_name_plural = "Skills"
        ordering = ['-level', 'name']
        unique_together = ['personal_info', 'name']

    def __str__(self):
        return f"{self.name} - {self.level}"

class Certification(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    personal_info = models.ForeignKey(PersonalInfo, on_delete=models.CASCADE, related_name='certifications')
    name = models.CharField(max_length=255)
    issuing_organization = models.CharField(max_length=200, blank=True)
    completion_date = models.DateField(null=True, blank=True)
    credential_url = models.URLField(blank=True)
    description = models.TextField(blank=True)
    certificate_file = models.FileField(upload_to='certifications/', blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Certification"
        verbose_name_plural = "Certifications"
        ordering = ['-completion_date', 'name']

    def __str__(self):
        return self.name


class Project(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    personal_info = models.ForeignKey(PersonalInfo, on_delete=models.CASCADE, related_name='projects')
    title = models.CharField(max_length=200)
    description = models.TextField()
    technologies = models.ManyToManyField(Skill, related_name='projects')
    project_url = models.URLField(blank=True)
    github_url = models.URLField(blank=True)
    image = models.ImageField(upload_to='projects/', blank=True)
    start_date = models.DateField()
    end_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Project"
        verbose_name_plural = "Projects"
        ordering = ['-end_date', '-start_date']

    def __str__(self):
        return self.title

class Achievement(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    personal_info = models.ForeignKey(PersonalInfo, on_delete=models.CASCADE, related_name='achievements')
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    image = models.ImageField(upload_to='achievements/', blank=True, null=True)
    date_achieved = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Achievement"
        verbose_name_plural = "Achievements"
        ordering = ['-date_achieved', 'title']

    def __str__(self):
        return self.title

    def delete(self, *args, **kwargs):
        # Delete the image file when the model instance is deleted
        if self.image:
            storage = self.image.storage
            name = self.image.name
            super().delete(*args, **kwargs)
            storage.delete(name)
        else:
            super().delete(*args, **kwargs)


class Contact(models.Model):
    first_name = models.CharField(
        max_length=100,
        default="First Name"
    )
    last_name = models.CharField(
        max_length=100,
        default="Last Name"
    )
    email = models.EmailField()
    phone = models.CharField(
        max_length=20,
        blank=True,
        null=True,
        default="",
        help_text='Format: (XXX) XXX-XXXX'
    )
    title = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        default="Title",
        help_text='Job title'
    )
    company = models.CharField(
        max_length=200,
        blank=True,
        null=True,
        default="Company"
    )
    city = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        default="City"
    )
    state = models.CharField(
        max_length=100,
        blank=True,
        null=True,
        default="State"
    )
    subject = models.CharField(
        max_length=200,
        default="Subject"
    )
    message = models.TextField(
        default="Your message here...",
        help_text='Message (10-2000 characters)'
    )
    created_at = models.DateTimeField(
        default=timezone.now
    )

    class Meta:
        ordering = ['-created_at']
        verbose_name = "Contact Message"
        verbose_name_plural = "Contact Messages"

    def __str__(self):
        return f"{self.first_name} {self.last_name} - {self.subject}"

    def clean(self):
        # Additional validation if needed
        if self.message and len(self.message.strip()) < 10:
            raise ValidationError('Message must be at least 10 characters long.')
        if self.message and len(self.message) > 2000:
            raise ValidationError('Message cannot exceed 2000 characters.')


class State(models.Model):
    code = models.CharField(max_length=2, unique=True)
    name = models.CharField(max_length=50)

    def __str__(self):
        return self.name

class CodeSample(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='code_samples')
    technology = models.ForeignKey(Skill, on_delete=models.CASCADE)
    code = models.TextField()
    filename = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['filename']
        unique_together = ['project', 'filename']

    def __str__(self):
        return f"{self.project.title} - {self.filename}"
# models.py - Add to your existing models.py

class ProjectFramework(models.Model):
    name = models.CharField(max_length=100)  # e.g., "Python MVC", "Java Spring", "C# MAUI"
    icon = models.ImageField(upload_to='frameworks/', blank=True)
    description = models.TextField()
    language = models.CharField(max_length=50)  # e.g., "Python", "Java", "C#"
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.language} - {self.name}"

class ProjectDemo(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='demos')
    framework = models.ForeignKey(ProjectFramework, on_delete=models.CASCADE)
    source_code = models.TextField(blank=True)  # Store demo code
    configuration = models.JSONField(default=dict)  # Store framework-specific config
    demo_url = models.URLField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.project.title} - {self.framework.name} Demo"

