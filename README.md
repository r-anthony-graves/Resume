
# ResumeProject

A Django-based **portfolio and project showcase application**.  
This project lets you present your résumé, work experience, education, skills, and achievements, while also providing a way to showcase coding or academic projects with file uploads, execution logs, and optional API endpoints.

---

## ✨ Features

### Résumé
- Store and display personal info, education, work experience, skills, and achievements.
- Contact form with email notifications.

### Projects
- Add projects with descriptions, files, screenshots, and execution logs.
- Upload and validate project files securely.
- Run code samples with execution limits.
- REST API endpoints for integration.

### Admin & Utilities
- Django admin to manage résumé content, projects, and contact messages.
- CSRF protection for forms.
- File validation (type, size, extension).
- Automatic cleanup of files when models are deleted.
- Environment-based settings with `.env` support.

---

## 🛠️ Tech Stack

- **Backend**: Django 5, Django REST Framework  
- **Database**: SQLite (default) or PostgreSQL (via `.env`)  
- **Frontend**: Django templates (Bootstrap-ready)  
- **Utilities**:  
  - `django-cleanup` (auto-delete files)  
  - `django-cors-headers`  
  - `django-storages`  
  - `django-mptt` (tree models)  
  - `python-magic` (file type validation)  
  - `whitenoise` (static file serving)  
  - `redis` (optional caching)  
  - `djangorestframework-simplejwt` (JWT auth)  

---

## 🚀 Getting Started

### 1. Clone the Repository
```bash
git clone https://github.com/yourusername/ResumeProject.git
cd ResumeProject
```

### 2. Create a Virtual Environment
```bash
python -m venv .venv

# Activate
# Windows (PowerShell)
.venv\Scripts\activate
# Linux / Mac
source .venv/bin/activate
```

### 3. Install Dependencies
```bash
pip install -r requirements.txt
```

### 4. Configure Environment Variables
Create a `.env` file in the project root:

```env
SECRET_KEY=your-secret-key
DEBUG=True
ALLOWED_HOSTS=127.0.0.1,localhost

EMAIL_HOST=smtp.example.com
EMAIL_PORT=587
EMAIL_HOST_USER=your-email@example.com
EMAIL_HOST_PASSWORD=your-password
EMAIL_USE_TLS=True
```

### 5. Apply Database Migrations
```bash
python manage.py migrate
```

### 6. Create a Superuser
```bash
python manage.py createsuperuser
```

### 7. Run the Development Server
```bash
python manage.py runserver 8080
```

Visit the site at: [http://127.0.0.1:8080/](http://127.0.0.1:8080/)

---

## 📂 Project Structure

```
ResumeProject/
│── manage.py
│── requirements.txt
│── .env.example
│
├── ResumeProject/      # Main project settings
├── resume/             # Résumé app (models, views, templates)
├── projects/           # Projects app (models, execution utils, APIs)
└── templates/          # Global templates
```

---

## 📬 Contact

For setup or customization help, use the contact form once the app is running,  
or reach out via [LinkedIn](https://linkedin.com/) / [GitHub](https://github.com/).

---

## ✅ Future Enhancements

- Add project tags and categories.
- Multi-user (multi-resume) support.
- Cloud storage integration (AWS S3, GCP).
- React/Vue frontend option.
- Deployment guides (Docker, Heroku).
- Project screenshots in portfolio display.

---
