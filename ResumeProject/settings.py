import os
from pathlib import Path
from datetime import timedelta
from dotenv import load_dotenv

# Build paths inside the project
BASE_DIR = Path(__file__).resolve().parent.parent

# Custom load_dotenv function
def load_dotenv(path):
    """Load environment variables from .env file"""
    if path.exists():
        with open(path) as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith('#'):
                    try:
                        key, value = line.split('=', 1)
                        os.environ.setdefault(key.strip(), value.strip().strip("'").strip('"'))
                    except ValueError:
                        continue

# Try to use python-dotenv if installed
try:
    from dotenv import load_dotenv
except ImportError:
    print("python-dotenv not installed. Using basic environment variable loader.")

# Load environment variables
load_dotenv(BASE_DIR / '.env')

# Security settings
SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY', 'django-insecure-your-development-key-here')
DEBUG = os.environ.get('DJANGO_DEBUG', 'True') == 'True'
ALLOWED_HOSTS = os.environ.get('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1,testserver').split(',')

# Application definition
INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',

    # Third-party apps
    'rest_framework',
    'corsheaders',
    'storages',
    'django_cleanup.apps.CleanupConfig',
    'mptt',

    # ...
    'resume.apps.ResumeConfig',

]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'ResumeProject.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [
            BASE_DIR / 'resume' / 'templates',        # Resume app templates
            BASE_DIR / 'projects' / 'templates',      # Projects app templates
        ],

        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]


WSGI_APPLICATION = 'ResumeProject.wsgi.application'

# Database
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': BASE_DIR / 'db.sqlite3',
    }
}

# Password validation
AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
        'OPTIONS': {
            'min_length': 9,
        }
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]

# Internationalization
LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

# Static files (CSS, JavaScript, Images)
STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
STATICFILES_DIRS = [BASE_DIR / 'static']

# Media files
MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

# Default primary key field type
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'



# Load environment variables
load_dotenv()

# Email configuration
EMAIL_BACKEND = 'django.core.mail.backends.smtp.EmailBackend'
EMAIL_HOST = os.environ.get('EMAIL_HOST', 'smtp.ionos.com')
EMAIL_PORT = int(os.environ.get('EMAIL_PORT', 587))
EMAIL_USE_TLS = os.environ.get('EMAIL_USE_TLS', 'True') == 'True'
EMAIL_HOST_USER = os.environ.get('EMAIL_HOST_USER', 'r_anthony@raygraves.com')
EMAIL_HOST_PASSWORD = os.environ.get('EMAIL_HOST_PASSWORD', '')
DEFAULT_FROM_EMAIL = os.environ.get('DEFAULT_FROM_EMAIL', 'r_anthony@raygraves.com')

# CORS settings
CORS_ALLOW_ALL_ORIGINS = True

# Rest Framework settings
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'rest_framework_simplejwt.authentication.JWTAuthentication',
        'rest_framework.authentication.SessionAuthentication',
    ),
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticatedOrReadOnly',
    ],
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 10,
    'DEFAULT_THROTTLE_CLASSES': [
        'rest_framework.throttling.AnonRateThrottle',
        'rest_framework.throttling.UserRateThrottle',
    ],
    'DEFAULT_THROTTLE_RATES': {
        'anon': '10/hour',
        'user': '100/hour',
        'code_execution': '20/hour',
    }
}

# JWT settings
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=60),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=1),
    'ROTATE_REFRESH_TOKENS': False,
    'BLACKLIST_AFTER_ROTATION': True,
}

# Projects App Settings
PROJECTS_SETTINGS = {
    'EXECUTION_ENABLED': os.environ.get('PROJECTS_EXECUTION_ENABLED', 'True') == 'True',
    'MAX_FILE_SIZE': 5 * 1024 * 1024,  # 5MB
    'SUPPORTED_LANGUAGES': {
        'python': {
            'versions': ['3.9', '3.10', '3.11'],
            'default_version': '3.9',
            'file_extension': '.py',
            'execution_mode': 'interpreted',
            'allowed_modules': [
                'math', 'random', 'datetime', 'collections',
                'itertools', 'functools', 'operator'
            ]
        },
        'javascript': {
            'versions': ['18', '20'],
            'default_version': '18',
            'file_extension': '.js',
            'execution_mode': 'interpreted',
            'runtime': 'node'
        },
        'java': {
            'versions': ['11', '17'],
            'default_version': '17',
            'file_extension': '.java',
            'execution_mode': 'compiled',
            'compile_command': 'javac {filename}',
            'run_command': 'java {classname}'
        },
        'csharp': {
            'versions': ['7.0'],
            'default_version': '7.0',
            'file_extension': '.cs',
            'execution_mode': 'compiled',
            'framework': 'dotnet'
        },
        'vbnet': {
            'versions': ['7.0'],
            'default_version': '7.0',
            'file_extension': '.vb',
            'execution_mode': 'compiled',
            'framework': 'dotnet'
        }
    },
    'EXECUTION_LIMITS': {
        'timeout_seconds': 30,
        'memory_mb': 512,
        'output_size_mb': 1
    },
    'SECURITY': {
        'enable_network': False,
        'allowed_paths': [str(BASE_DIR / 'media' / 'projects' / 'workspace')],
        'restricted_commands': ['rm', 'del', 'format', 'shutdown', 'reboot']
    }
}

# Media directories for projects
PROJECT_MEDIA_DIRS = {
    'WORKSPACE': BASE_DIR / 'media' / 'projects' / 'workspace',
    'OUTPUTS': BASE_DIR / 'media' / 'projects' / 'outputs',
    'TEMP': BASE_DIR / 'media' / 'projects' / 'temp'
}

# Logging configuration
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'verbose': {
            'format': '{levelname} {asctime} {module} {process:d} {thread:d} {message}',
            'style': '{',
        },
        'simple': {
            'format': '{levelname} {message}',
            'style': '{',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'simple',
        },
        'file': {
            'class': 'logging.FileHandler',
            'filename': BASE_DIR / 'logs' / 'django.log',
            'formatter': 'verbose',
        },
        'projects': {
            'class': 'logging.FileHandler',
            'filename': BASE_DIR / 'logs' / 'projects.log',
            'formatter': 'verbose',
        },
        'projects_execution': {
            'class': 'logging.FileHandler',
            'filename': BASE_DIR / 'logs' / 'projects_execution.log',
            'formatter': 'verbose',
        }
    },
    'loggers': {
        'django': {
            'handlers': ['console', 'file'],
            'level': os.environ.get('DJANGO_LOG_LEVEL', 'INFO'),
            'propagate': True,
        },
        'projects': {
            'handlers': ['console', 'projects', 'projects_execution'],
            'level': 'INFO',
            'propagate': True,
        }
    },
    'root': {
        'handlers': ['console'],
        'level': 'INFO',
    }
}

# Security Headers
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_BROWSER_XSS_FILTER = True
X_FRAME_OPTIONS = 'DENY'
SECURE_HSTS_SECONDS = 31536000 if not DEBUG else 0
SECURE_HSTS_INCLUDE_SUBDOMAINS = not DEBUG
SECURE_HSTS_PRELOAD = not DEBUG
SECURE_SSL_REDIRECT = not DEBUG
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG

# File upload settings
FILE_UPLOAD_MAX_MEMORY_SIZE = 5242880  # 5MB
FILE_UPLOAD_PERMISSIONS = 0o644
FILE_UPLOAD_DIRECTORY_PERMISSIONS = 0o755

PROJECT_MEDIA_DIRS = {
    'WORKSPACE': BASE_DIR / 'media' / 'projects' / 'workspace',
    'OUTPUTS': BASE_DIR / 'media' / 'projects' / 'outputs',
    'TEMP': BASE_DIR / 'media' / 'projects' / 'temp'
}