from django.urls import path
from . import views

app_name = 'resume'

urlpatterns = [
    # Main views
    path('', views.resume, name='home'),
    path('view/', views.resume_view, name='resume'),  # Changed from resume/

    # Detail views
    path('education/', views.education_detail, name='education'),
    path('experience/', views.work_experience_detail, name='experience'),
    path('skills/', views.skills_detail, name='skills'),
    path('achievements/', views.achievements_detail, name='achievements'),

    # Contact and API endpoints
    path('contact/', views.contact, name='contact'),
    path('states/', views.states_api, name='states_api'),
    path('api/states/', views.get_states, name='get_states'),

    # Testing endpoints
    path('test-email/', views.test_email, name='test_email'),
    # Project showcase section
    path('projects/', views.projects, name='projects'),  # -> project_list.html
    path('showcase/', views.project_demo, name='showcase_list'),
    path('showcase/<uuid:project_id>/', views.demo_details, name='demo_details'),
    path('showcase/<uuid:project_id>/framework/<int:framework_id>/',
         views.demo_details, name='demo_details_framework'),
    path('showcase/<uuid:project_id>/code/',
         views.project_code, name='project_code'),
    path('showcase/<uuid:project_id>/code/<str:filename>/',
         views.project_code, name='project_code_file'),

]